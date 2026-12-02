-- Qué trae el archivo de cada versión de patrón (Ingresos: facturas, notas crédito…; Activos fijos:
-- costo, depreciación), declarado por el administrador. Solo informa: no cambia cómo se lee.
ALTER TABLE "versiones_patron_archivo_modulo" ADD COLUMN "contenido_declarado" TEXT;
