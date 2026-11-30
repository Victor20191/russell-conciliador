-- Filas de Excel (contando las vacías) del encabezado y de la primera fila de datos en el archivo de
-- cada versión de patrón: el listado de patrones las muestra como se ven en Excel.
ALTER TABLE "versiones_patron_archivo_modulo" ADD COLUMN "fila_encabezado_excel" INTEGER;
ALTER TABLE "versiones_patron_archivo_modulo" ADD COLUMN "primera_fila_datos_excel" INTEGER;
