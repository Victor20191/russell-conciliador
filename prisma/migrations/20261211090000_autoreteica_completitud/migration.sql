-- AutoReteICA · Fase 4 (11/Dic/2026): completitud, vistas y Excel.
--   periodo_sin_declaracion_ica   un período esperado de un municipio sin declaración, con su causal
--                                 y quién la registró y cuándo. Cuenta como resuelto en la
--                                 completitud. Única por cliente, municipio, año y mes final (D5:
--                                 el bimestre 4 es el 8). Es del cliente y del año, como las
--                                 declaraciones: la comparten los cargues del año. Nace vacía.
-- Aditiva: no toca ninguna tabla existente ni agrega columnas (retirar un municipio del cargue usa
-- las columnas estado, motivo_retiro, retirado_por y retirado_en que cargue_ica_municipio ya tiene).
-- La FK hacia municipio_ica va con ON DELETE RESTRICT, como las demás tablas del módulo; la del
-- cliente es suave (solo el entero). Generada con
-- `prisma migrate diff --from-schema … --to-schema … --script` sin conectarse a la base. Se aplica
-- con `npm run db:deploy` cuando el usuario lo autorice.

-- CreateTable
CREATE TABLE "periodo_sin_declaracion_ica" (
    "id" SERIAL NOT NULL,
    "cliente_id" INTEGER NOT NULL,
    "municipio_id" INTEGER NOT NULL,
    "anio" INTEGER NOT NULL,
    "mes_final" INTEGER NOT NULL,
    "causal" TEXT NOT NULL,
    "registrado_por" TEXT,
    "registrado_por_id" INTEGER,
    "registrado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "periodo_sin_declaracion_ica_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "periodo_sin_declaracion_ica_cliente_id_municipio_id_anio_me_key" ON "periodo_sin_declaracion_ica"("cliente_id", "municipio_id", "anio", "mes_final");

-- AddForeignKey
ALTER TABLE "periodo_sin_declaracion_ica" ADD CONSTRAINT "periodo_sin_declaracion_ica_municipio_id_fkey" FOREIGN KEY ("municipio_id") REFERENCES "municipio_ica"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

