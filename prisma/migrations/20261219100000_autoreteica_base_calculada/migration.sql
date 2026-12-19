-- AutoReteICA · Base gravable calculada (19/Dic/2026).
--   declaracion_ica_cargada.base_calculada   cuando el formulario no trae la base gravable (campo 4),
--                                            los renglones de los que se calcula (hasta tres) y la
--                                            tarifa por mil de cada uno: base = valor ÷ tarifa. Lleva
--                                            la llave y el rótulo de cada renglón, para proponer el
--                                            mismo cálculo en la siguiente declaración del municipio.
-- Aditiva: una columna JSONB que admite nulos y nace vacía; no toca ningún dato existente. El código
-- desplegado antes de este cambio no la lee ni la escribe. Se aplica con `npm run db:deploy` cuando
-- el usuario lo autorice.

-- AlterTable
ALTER TABLE "declaracion_ica_cargada" ADD COLUMN "base_calculada" JSONB;
