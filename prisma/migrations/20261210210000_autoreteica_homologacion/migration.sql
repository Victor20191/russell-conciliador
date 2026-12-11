-- AutoReteICA · Fase 3 (10/Dic/2026): confirmar y homologar.
--   homologacion_campo_ica   qué rótulo de cada municipio corresponde a qué campo (D6). Única por
--                            municipio y llave (ROTULO|COLUMNA|aparición). Nace vacía: se llena con
--                            cada confirmación y se edita a mano en Configuración.
-- Aditiva: no toca ninguna tabla existente ni agrega columnas. La FK hacia municipio_ica va con
-- ON DELETE RESTRICT, como las demás tablas del módulo. Generada con
-- `prisma migrate diff --from-schema … --to-schema … --script` sin conectarse a la base. Se aplica
-- con `npm run db:deploy` cuando el usuario lo autorice.

-- CreateTable
CREATE TABLE "homologacion_campo_ica" (
    "id" SERIAL NOT NULL,
    "municipio_id" INTEGER NOT NULL,
    "llave" TEXT NOT NULL,
    "rotulo" TEXT NOT NULL,
    "columna" TEXT,
    "renglon_visto" TEXT,
    "campo" TEXT NOT NULL,
    "origen" TEXT NOT NULL,
    "usos" INTEGER NOT NULL DEFAULT 0,
    "ultimo_uso_en" TIMESTAMPTZ(3),
    "actualizado_por" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "homologacion_campo_ica_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "homologacion_campo_ica_municipio_id_llave_key" ON "homologacion_campo_ica"("municipio_id", "llave");

-- AddForeignKey
ALTER TABLE "homologacion_campo_ica" ADD CONSTRAINT "homologacion_campo_ica_municipio_id_fkey" FOREIGN KEY ("municipio_id") REFERENCES "municipio_ica"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
