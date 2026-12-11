-- AutoReteICA (11/Dic/2026): los vencimientos pasan a ser un calendario del municipio.
--   vencimiento_municipio_ica   la fecha de cada período por municipio, periodicidad (Mensual o
--                               Bimestral: un municipio puede tener las dos tablas), año gravable,
--                               mes final y último dígito del NIT (0 a 9, sin el de verificación).
--                               Cada cliente toma la de su periodicidad y su dígito.
--   vencimiento_ica             (por cliente) se retira: la reemplaza el calendario.
-- Antes de borrar vencimiento_ica se comprueba que esté vacía: si tiene filas, la migración se
-- detiene sin cambiar nada. La FK hacia municipio_ica va con ON DELETE RESTRICT (un municipio con
-- calendario no se borra). Generada con `prisma migrate diff --from-schema … --to-schema … --script`
-- y la comprobación agregada a mano. Se aplica con `npm run db:deploy` cuando el usuario lo autorice.

-- Comprobación: vencimiento_ica debe estar vacía
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "vencimiento_ica") THEN
    RAISE EXCEPTION 'vencimiento_ica tiene vencimientos por cliente: no se retira. Revisa antes de migrar al calendario por municipio.';
  END IF;
END $$;

-- DropForeignKey
ALTER TABLE "vencimiento_ica" DROP CONSTRAINT "vencimiento_ica_municipio_id_fkey";

-- DropTable
DROP TABLE "vencimiento_ica";

-- CreateTable
CREATE TABLE "vencimiento_municipio_ica" (
    "id" SERIAL NOT NULL,
    "municipio_id" INTEGER NOT NULL,
    "periodicidad" TEXT NOT NULL,
    "anio" INTEGER NOT NULL,
    "mes_final" INTEGER NOT NULL,
    "digito" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "cargado_por" TEXT,
    "cargado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vencimiento_municipio_ica_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "vencimiento_municipio_ica_anio_digito_idx" ON "vencimiento_municipio_ica"("anio", "digito");

-- CreateIndex
CREATE UNIQUE INDEX "vencimiento_municipio_ica_municipio_id_periodicidad_anio_me_key" ON "vencimiento_municipio_ica"("municipio_id", "periodicidad", "anio", "mes_final", "digito");

-- AddForeignKey
ALTER TABLE "vencimiento_municipio_ica" ADD CONSTRAINT "vencimiento_municipio_ica_municipio_id_fkey" FOREIGN KEY ("municipio_id") REFERENCES "municipio_ica"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
