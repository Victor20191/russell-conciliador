-- Funciones en beta: un interruptor por función (Configuración › Parámetros). Sin fila manda el valor
-- de fábrica del catálogo del código, así que la tabla nace vacía.
CREATE TABLE "funciones_beta" (
    "id" SERIAL NOT NULL,
    "clave" TEXT NOT NULL,
    "activa" BOOLEAN NOT NULL,
    "actualizado_por" TEXT,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "funciones_beta_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "funciones_beta_clave_key" ON "funciones_beta"("clave");
