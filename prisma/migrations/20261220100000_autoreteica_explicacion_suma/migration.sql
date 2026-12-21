-- AutoReteICA · Explicación de la diferencia en la suma (20/Dic/2026).
--   declaracion_ica_cargada.explicacion_suma   por qué la suma de los campos no da el total a pagar.
--                                              Quien revisa la escribe en «Revisar»; sin ella, una
--                                              declaración con esa diferencia no se confirma.
-- Aditiva: una columna de texto que admite nulos y nace vacía; no toca ningún dato existente. El código
-- desplegado antes de este cambio no la lee ni la escribe. Se aplica con `npm run db:deploy` cuando
-- el usuario lo autorice.

-- AlterTable
ALTER TABLE "declaracion_ica_cargada" ADD COLUMN "explicacion_suma" TEXT;
