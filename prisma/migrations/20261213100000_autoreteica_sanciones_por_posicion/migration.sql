-- AutoReteICA: las sanciones (campos 10 y 11) van por su orden en el formulario, no por su tipo:
-- «Sanción 1» es la primera que aparece y «Sanción 2» la segunda. El tipo (extemporaneidad, corrección,
-- inexactitud, por no declarar u otra) se elige en cada declaración y se guarda aparte.
--
-- Lo ya guardado pasa así:
--   * En cada declaración, de las dos sanciones de antes (extemporaneidad y corrección) es la 1 la que
--     tiene el renglón que aparece primero; si solo una tiene renglón, esa es la 1; sin renglones, la
--     de extemporaneidad. Así cambian sus renglones, sus valores confirmados, sus «No viene» y lo
--     corregido a mano.
--   * Las confirmadas (y las reabiertas, que conservan lo confirmado) con una sanción mayor que 0
--     guardan su tipo (el del campo en que estaba). Las demás por confirmar, solo si quien revisaba
--     eligió ese campo a mano.
--   * En la homologación de cada municipio, la 1 es la del renglón visto con el número menor.
--   * La lectura de la IA (lectura_json) no se toca: el código lee las claves de antes.

-- 1. Columnas nuevas.
ALTER TABLE "declaracion_ica_cargada" ADD COLUMN "sancion_1" DECIMAL(18,2);
ALTER TABLE "declaracion_ica_cargada" ADD COLUMN "sancion_2" DECIMAL(18,2);
ALTER TABLE "declaracion_ica_cargada" ADD COLUMN "tipo_sancion_1" TEXT;
ALTER TABLE "declaracion_ica_cargada" ADD COLUMN "cual_sancion_1" TEXT;
ALTER TABLE "declaracion_ica_cargada" ADD COLUMN "tipo_sancion_2" TEXT;
ALTER TABLE "declaracion_ica_cargada" ADD COLUMN "cual_sancion_2" TEXT;

-- 2. La posición de cada sanción de antes en cada declaración.
CREATE TEMP TABLE "sancion_posicion_declaracion" AS
WITH "presentes" AS (
  SELECT "declaracion_id", "campo", MIN("orden") AS "orden"
  FROM "campo_declaracion_ica"
  WHERE "campo" IN ('sancion_extemporaneidad', 'sancion_correccion')
  GROUP BY "declaracion_id", "campo"
),
"todas" AS (
  SELECT d."id" AS "declaracion_id", c."campo", c."defecto", p."orden"
  FROM "declaracion_ica_cargada" d
  CROSS JOIN (VALUES ('sancion_extemporaneidad', 1), ('sancion_correccion', 2)) AS c("campo", "defecto")
  LEFT JOIN "presentes" p ON p."declaracion_id" = d."id" AND p."campo" = c."campo"
)
SELECT "declaracion_id", "campo",
  ROW_NUMBER() OVER (PARTITION BY "declaracion_id" ORDER BY "orden" NULLS LAST, "defecto") AS "posicion"
FROM "todas";

-- 3. El tipo, antes de cambiar los renglones (se mira el campo de antes).
UPDATE "declaracion_ica_cargada" d
SET "tipo_sancion_1" = CASE p."campo" WHEN 'sancion_extemporaneidad' THEN 'extemporaneidad' ELSE 'correccion' END
FROM "sancion_posicion_declaracion" p
WHERE p."declaracion_id" = d."id" AND p."posicion" = 1
  AND (
    ((d."estado" = 'confirmado' OR (d."estado" = 'por_confirmar' AND d."reabierta_en" IS NOT NULL)) AND COALESCE(CASE p."campo" WHEN 'sancion_extemporaneidad' THEN d."sancion_extemporaneidad" ELSE d."sancion_correccion" END, 0) > 0)
    OR (d."estado" = 'por_confirmar' AND EXISTS (
      SELECT 1 FROM "campo_declaracion_ica" r
      WHERE r."declaracion_id" = d."id" AND r."campo" = p."campo" AND r."origen_campo" = 'usuario' AND COALESCE(r."valor", 0) > 0
    ))
  );

UPDATE "declaracion_ica_cargada" d
SET "tipo_sancion_2" = CASE p."campo" WHEN 'sancion_extemporaneidad' THEN 'extemporaneidad' ELSE 'correccion' END
FROM "sancion_posicion_declaracion" p
WHERE p."declaracion_id" = d."id" AND p."posicion" = 2
  AND (
    ((d."estado" = 'confirmado' OR (d."estado" = 'por_confirmar' AND d."reabierta_en" IS NOT NULL)) AND COALESCE(CASE p."campo" WHEN 'sancion_extemporaneidad' THEN d."sancion_extemporaneidad" ELSE d."sancion_correccion" END, 0) > 0)
    OR (d."estado" = 'por_confirmar' AND EXISTS (
      SELECT 1 FROM "campo_declaracion_ica" r
      WHERE r."declaracion_id" = d."id" AND r."campo" = p."campo" AND r."origen_campo" = 'usuario' AND COALESCE(r."valor", 0) > 0
    ))
  );

-- 4. Los valores confirmados.
UPDATE "declaracion_ica_cargada" d
SET "sancion_1" = CASE p."campo" WHEN 'sancion_extemporaneidad' THEN d."sancion_extemporaneidad" ELSE d."sancion_correccion" END,
    "sancion_2" = CASE p."campo" WHEN 'sancion_extemporaneidad' THEN d."sancion_correccion" ELSE d."sancion_extemporaneidad" END
FROM "sancion_posicion_declaracion" p
WHERE p."declaracion_id" = d."id" AND p."posicion" = 1;

-- 5. Los renglones.
UPDATE "campo_declaracion_ica" r
SET "campo" = 'sancion_' || p."posicion"
FROM "sancion_posicion_declaracion" p
WHERE p."declaracion_id" = r."declaracion_id" AND p."campo" = r."campo";

-- 6. «No viene» y lo corregido a mano (JSON con las claves de los campos).
UPDATE "declaracion_ica_cargada" d
SET "campos_ausentes" = replace(replace(d."campos_ausentes"::text,
      '"sancion_extemporaneidad"', '"sancion_' || pe."posicion" || '"'),
      '"sancion_correccion"', '"sancion_' || pc."posicion" || '"')::jsonb
FROM "sancion_posicion_declaracion" pe, "sancion_posicion_declaracion" pc
WHERE pe."declaracion_id" = d."id" AND pe."campo" = 'sancion_extemporaneidad'
  AND pc."declaracion_id" = d."id" AND pc."campo" = 'sancion_correccion'
  AND d."campos_ausentes" IS NOT NULL
  AND d."campos_ausentes"::text LIKE '%"sancion\_%';

UPDATE "declaracion_ica_cargada" d
SET "corregido_a_mano" = replace(replace(d."corregido_a_mano"::text,
      '"sancion_extemporaneidad"', '"sancion_' || pe."posicion" || '"'),
      '"sancion_correccion"', '"sancion_' || pc."posicion" || '"')::jsonb
FROM "sancion_posicion_declaracion" pe, "sancion_posicion_declaracion" pc
WHERE pe."declaracion_id" = d."id" AND pe."campo" = 'sancion_extemporaneidad'
  AND pc."declaracion_id" = d."id" AND pc."campo" = 'sancion_correccion'
  AND d."corregido_a_mano" IS NOT NULL
  AND d."corregido_a_mano"::text LIKE '%"sancion\_%';

-- 7. La homologación: por municipio, la 1 es la del renglón visto con el número menor.
CREATE TEMP TABLE "sancion_posicion_municipio" AS
WITH "presentes" AS (
  SELECT "municipio_id", "campo",
    MIN(CASE WHEN "renglon_visto" ~ '^[0-9]+(\.[0-9]+)?$' THEN "renglon_visto"::numeric END) AS "orden"
  FROM "homologacion_campo_ica"
  WHERE "campo" IN ('sancion_extemporaneidad', 'sancion_correccion')
  GROUP BY "municipio_id", "campo"
),
"municipios" AS (SELECT DISTINCT "municipio_id" FROM "presentes"),
"todas" AS (
  SELECT m."municipio_id", c."campo", c."defecto", p."orden", p."campo" IS NOT NULL AS "presente"
  FROM "municipios" m
  CROSS JOIN (VALUES ('sancion_extemporaneidad', 1), ('sancion_correccion', 2)) AS c("campo", "defecto")
  LEFT JOIN "presentes" p ON p."municipio_id" = m."municipio_id" AND p."campo" = c."campo"
)
SELECT "municipio_id", "campo",
  ROW_NUMBER() OVER (PARTITION BY "municipio_id" ORDER BY "presente" DESC, "orden" NULLS LAST, "defecto") AS "posicion"
FROM "todas";

UPDATE "homologacion_campo_ica" h
SET "campo" = 'sancion_' || p."posicion"
FROM "sancion_posicion_municipio" p
WHERE p."municipio_id" = h."municipio_id" AND p."campo" = h."campo";

-- 8. Fuera las columnas de antes y las tablas de paso.
ALTER TABLE "declaracion_ica_cargada" DROP COLUMN "sancion_extemporaneidad";
ALTER TABLE "declaracion_ica_cargada" DROP COLUMN "sancion_correccion";
DROP TABLE "sancion_posicion_declaracion";
DROP TABLE "sancion_posicion_municipio";
