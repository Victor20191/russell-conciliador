-- AutoReteICA (11/Dic/2026): la clase de cada municipio del catálogo.
--   municipio_ica.clase   «auto» si las declaraciones del municipio son solo de autorretención,
--                         «rete_auto» si son de retención y autorretención; NULL = sin definir.
--                         Es del municipio (la misma para todos los clientes): se edita en
--                         Municipios ICA y se confirma al agregar documentos en un cargue.
-- Aditiva: una columna que admite NULL, sin valor por defecto ni relleno; los municipios que ya
-- existen quedan sin definir. No toca ninguna otra tabla. Se aplica con `npm run db:deploy` cuando
-- el usuario lo autorice.

-- AlterTable
ALTER TABLE "municipio_ica" ADD COLUMN "clase" TEXT;
