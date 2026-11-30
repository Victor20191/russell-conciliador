-- Columnas vacías con que empieza la hoja de la muestra de cada versión de patrón: las letras
-- del listado de patrones son las del archivo (las del editor) y no las de la grilla.
ALTER TABLE "versiones_patron_archivo_modulo" ADD COLUMN "columna_inicial" INTEGER NOT NULL DEFAULT 0;
