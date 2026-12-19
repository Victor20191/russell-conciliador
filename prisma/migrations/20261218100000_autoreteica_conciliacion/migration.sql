-- AutoReteICA · Conciliación de ingresos por municipio (18/Dic/2026).
--   auxiliar_ingreso_ica          un archivo de ingresos (clase 4) del ERP del cliente adjunto a un
--                                 cargue: sus columnas, los meses que cubre, el total y quién lo cargó.
--                                 Puede haber varios por cargue (uno por mes).
--   auxiliar_ingreso_ica_renglon  los ingresos de ese archivo sumados por cuenta, centro de costo,
--                                 municipio y mes.
--   ubicacion_ingreso_ica         la tabla del cliente que lleva cada centro de costo (o la ciudad que
--                                 su ERP escribe con otro nombre) a un municipio. Única por cliente,
--                                 tipo y llave.
-- Aditiva: no toca ninguna tabla existente ni agrega columnas, y las tres nacen vacías. Los archivos se
-- borran con su cargue (CASCADE); la tabla de centros es del cliente y se conserva. La FK hacia
-- municipio_ica va con ON DELETE RESTRICT, como las demás del módulo; la del cliente es suave (solo el
-- entero). Generada con `prisma migrate diff --from-schema … --to-schema … --script` sin conectarse a
-- la base. Se aplica con `npm run db:deploy` cuando el usuario lo autorice.

-- CreateTable
CREATE TABLE "auxiliar_ingreso_ica" (
    "id" SERIAL NOT NULL,
    "cargue_id" INTEGER NOT NULL,
    "nombre_archivo" TEXT NOT NULL,
    "huella" TEXT NOT NULL,
    "tamano_bytes" INTEGER NOT NULL,
    "mapeo_json" JSONB NOT NULL,
    "con_fecha" BOOLEAN NOT NULL,
    "mes_desde" INTEGER NOT NULL,
    "mes_hasta" INTEGER NOT NULL,
    "filas" INTEGER NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "avisos_json" JSONB,
    "cargado_por" TEXT,
    "cargado_por_id" INTEGER,
    "cargado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auxiliar_ingreso_ica_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auxiliar_ingreso_ica_renglon" (
    "id" SERIAL NOT NULL,
    "auxiliar_id" INTEGER NOT NULL,
    "cuenta" TEXT NOT NULL,
    "nombre_cuenta" TEXT,
    "centro" TEXT,
    "nombre_centro" TEXT,
    "municipio" TEXT,
    "mes" INTEGER,
    "valor" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "auxiliar_ingreso_ica_renglon_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ubicacion_ingreso_ica" (
    "id" SERIAL NOT NULL,
    "cliente_id" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "llave" TEXT NOT NULL,
    "texto" TEXT NOT NULL,
    "nombre" TEXT,
    "municipio_id" INTEGER,
    "municipio_texto" TEXT,
    "actualizado_por" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ubicacion_ingreso_ica_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "auxiliar_ingreso_ica_cargue_id_idx" ON "auxiliar_ingreso_ica"("cargue_id");

-- CreateIndex
CREATE INDEX "auxiliar_ingreso_ica_renglon_auxiliar_id_idx" ON "auxiliar_ingreso_ica_renglon"("auxiliar_id");

-- CreateIndex
CREATE UNIQUE INDEX "ubicacion_ingreso_ica_cliente_id_tipo_llave_key" ON "ubicacion_ingreso_ica"("cliente_id", "tipo", "llave");

-- AddForeignKey
ALTER TABLE "auxiliar_ingreso_ica" ADD CONSTRAINT "auxiliar_ingreso_ica_cargue_id_fkey" FOREIGN KEY ("cargue_id") REFERENCES "cargue_ica"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auxiliar_ingreso_ica_renglon" ADD CONSTRAINT "auxiliar_ingreso_ica_renglon_auxiliar_id_fkey" FOREIGN KEY ("auxiliar_id") REFERENCES "auxiliar_ingreso_ica"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ubicacion_ingreso_ica" ADD CONSTRAINT "ubicacion_ingreso_ica_municipio_id_fkey" FOREIGN KEY ("municipio_id") REFERENCES "municipio_ica"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

