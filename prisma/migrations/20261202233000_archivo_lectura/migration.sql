-- Con qué se leyó CADA archivo de un cargue (2/Dic/2026, pedido del usuario): un cargue con archivos
-- agregados solo guardaba el patrón del principal. Solo AGREGA columnas vacías: el código anterior
-- las ignora (puede aplicarse antes de desplegar). Los archivos ya agregados se completan con
-- `npm run db:cargues:lectura-anexos`.
ALTER TABLE "archivos_originales_modulo" ADD COLUMN "origen_extraccion" TEXT;
ALTER TABLE "archivos_originales_modulo" ADD COLUMN "patron_version_id" INTEGER;
ALTER TABLE "archivos_originales_modulo" ADD COLUMN "patron_coincidencia" INTEGER;
ALTER TABLE "archivos_originales_modulo" ADD COLUMN "formato_manual_id" INTEGER;
