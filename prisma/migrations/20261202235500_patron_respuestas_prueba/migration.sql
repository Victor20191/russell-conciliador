-- Las respuestas de la carga con que el administrador prueba el mapeo de cada versión de patrón
-- (2/Dic/2026, pedido del usuario): el editor las traía siempre en lo mismo. Solo AGREGA una columna
-- vacía: el código anterior la ignora (puede aplicarse antes de desplegar).
ALTER TABLE "versiones_patron_archivo_modulo" ADD COLUMN "respuestas_prueba" JSONB;
