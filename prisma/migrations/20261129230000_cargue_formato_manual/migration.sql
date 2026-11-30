-- Con qué formato propio del cliente se leyó cada cargue (29/Nov/2026, pedido del usuario): la
-- pestaña «Formatos propios» lista en qué cargues se usó cada uno. Solo AGREGA una columna vacía:
-- el código anterior la ignora (puede aplicarse antes de desplegar). Los cargues anteriores se
-- completan con `npm run db:cargues:formato-propio`.
ALTER TABLE "modulo_dato_encabezado" ADD COLUMN "formato_manual_id" INTEGER;
