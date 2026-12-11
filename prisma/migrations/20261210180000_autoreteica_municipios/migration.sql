-- AutoReteICA · Fase 1 (10/Dic/2026): municipios y configuración por cliente.
--   municipio_ica          catálogo global de municipios y distritos que reciben ICA.
--   cliente_municipio_ica  en qué municipios declara cada cliente y con qué periodicidad.
--   vencimiento_ica        fecha de vencimiento por cliente, municipio, año y mes final (D5).
-- Aditiva: no toca ninguna tabla existente. Las FK hacia clientes y usuarios son suaves
-- (solo el entero); hacia municipio_ica van con ON DELETE RESTRICT (un municipio con uso
-- no se borra). Generada con `prisma migrate diff --from-schema … --to-schema … --script`
-- sin conectarse a la base. Se aplica con `npm run db:deploy` cuando el usuario lo autorice.

-- CreateTable
CREATE TABLE "municipio_ica" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "departamento" TEXT NOT NULL,
    "codigo_dane" TEXT,
    "llave" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creado_por" TEXT,
    "creado_por_id" INTEGER,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "municipio_ica_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cliente_municipio_ica" (
    "id" SERIAL NOT NULL,
    "cliente_id" INTEGER NOT NULL,
    "municipio_id" INTEGER NOT NULL,
    "periodicidad" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "origen" TEXT NOT NULL,
    "nota" TEXT,
    "actualizado_por" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cliente_municipio_ica_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vencimiento_ica" (
    "id" SERIAL NOT NULL,
    "cliente_id" INTEGER NOT NULL,
    "municipio_id" INTEGER NOT NULL,
    "anio" INTEGER NOT NULL,
    "mes_final" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "cargado_por" TEXT,
    "cargado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vencimiento_ica_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "municipio_ica_llave_key" ON "municipio_ica"("llave");

-- CreateIndex
CREATE UNIQUE INDEX "cliente_municipio_ica_cliente_id_municipio_id_key" ON "cliente_municipio_ica"("cliente_id", "municipio_id");

-- CreateIndex
CREATE UNIQUE INDEX "vencimiento_ica_cliente_id_municipio_id_anio_mes_final_key" ON "vencimiento_ica"("cliente_id", "municipio_id", "anio", "mes_final");

-- AddForeignKey
ALTER TABLE "cliente_municipio_ica" ADD CONSTRAINT "cliente_municipio_ica_municipio_id_fkey" FOREIGN KEY ("municipio_id") REFERENCES "municipio_ica"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vencimiento_ica" ADD CONSTRAINT "vencimiento_ica_municipio_id_fkey" FOREIGN KEY ("municipio_id") REFERENCES "municipio_ica"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
