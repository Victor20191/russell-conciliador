-- AutoReteICA · Fase 2 (10/Dic/2026): cargue y lectura con IA.
--   cargue_ica               un cargue por cliente y fecha de corte; se llena por partes.
--   cargue_ica_municipio     municipios del cargue, con la periodicidad copiada al entrar.
--   declaracion_ica_cargada  cada declaración leída; es del cliente y del año, no del cargue.
--   campo_declaracion_ica    cada dato rotulado de la declaración, con su clasificación.
-- Aditiva: no toca ninguna tabla existente. Las FK hacia clientes y usuarios son suaves (solo el
-- entero), igual que cargue_origen_id (borrar un cargue deja sus declaraciones). Hacia
-- municipio_ica van con ON DELETE RESTRICT; los municipios de un cargue y los campos de una
-- declaración se borran en cascada con su padre. Generada con
-- `prisma migrate diff --from-schema … --to-schema … --script` sin conectarse a la base. Se aplica
-- con `npm run db:deploy` cuando el usuario lo autorice.

-- CreateTable
CREATE TABLE "cargue_ica" (
    "id" SERIAL NOT NULL,
    "cliente_id" INTEGER NOT NULL,
    "nombre_cliente" TEXT NOT NULL,
    "nit_cliente" TEXT NOT NULL,
    "anio" INTEGER NOT NULL,
    "mes_corte" INTEGER NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'abierto',
    "creado_por" TEXT,
    "creado_por_id" INTEGER,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cargue_ica_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cargue_ica_municipio" (
    "id" SERIAL NOT NULL,
    "cargue_id" INTEGER NOT NULL,
    "municipio_id" INTEGER NOT NULL,
    "periodicidad" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'activo',
    "motivo_retiro" TEXT,
    "agregado_por" TEXT,
    "agregado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retirado_por" TEXT,
    "retirado_en" TIMESTAMPTZ(3),

    CONSTRAINT "cargue_ica_municipio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "declaracion_ica_cargada" (
    "id" SERIAL NOT NULL,
    "cliente_id" INTEGER NOT NULL,
    "municipio_id" INTEGER NOT NULL,
    "anio" INTEGER NOT NULL,
    "mes_final" INTEGER,
    "periodicidad" TEXT,
    "clase" TEXT,
    "tipo" TEXT NOT NULL DEFAULT 'inicial',
    "numero" TEXT,
    "numero_corregido" TEXT,
    "establecimiento" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'por_confirmar',
    "presentada" BOOLEAN,
    "borrador" BOOLEAN NOT NULL DEFAULT false,
    "entidad_leida" TEXT,
    "nit_leido" TEXT,
    "dv_leido" TEXT,
    "razon_social" TEXT,
    "fecha_presentacion" DATE,
    "fecha_limite_leida" DATE,
    "fecha_pago" DATE,
    "base" DECIMAL(18,2),
    "autorretencion_ica" DECIMAL(18,2),
    "sancion_extemporaneidad" DECIMAL(18,2),
    "sancion_correccion" DECIMAL(18,2),
    "intereses" DECIMAL(18,2),
    "bomberil" DECIMAL(18,2),
    "avisos_tableros" DECIMAL(18,2),
    "seguridad" DECIMAL(18,2),
    "retenciones_a_favor" DECIMAL(18,2),
    "total_a_pagar" DECIMAL(18,2),
    "reteica_terceros" DECIMAL(18,2),
    "otro_suma" DECIMAL(18,2),
    "otro_resta" DECIMAL(18,2),
    "campos_ausentes" JSONB,
    "nombre_archivo" TEXT NOT NULL,
    "tipo_archivo" TEXT NOT NULL,
    "clave_objeto" TEXT,
    "huella_sha256" TEXT NOT NULL,
    "tamano_bytes" INTEGER NOT NULL,
    "lectura_json" JSONB NOT NULL,
    "modelo_lectura" TEXT NOT NULL,
    "controles_json" JSONB NOT NULL,
    "corregido_a_mano" JSONB,
    "cargue_origen_id" INTEGER,
    "cargado_por" TEXT,
    "cargado_por_id" INTEGER,
    "confirmado_por" TEXT,
    "confirmado_por_id" INTEGER,
    "confirmado_en" TIMESTAMPTZ(3),
    "descartado_por" TEXT,
    "descartado_en" TIMESTAMPTZ(3),
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "declaracion_ica_cargada_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campo_declaracion_ica" (
    "id" SERIAL NOT NULL,
    "declaracion_id" INTEGER NOT NULL,
    "orden" INTEGER NOT NULL,
    "renglon" TEXT,
    "rotulo" TEXT NOT NULL,
    "columna" TEXT,
    "seccion" TEXT,
    "valor_texto" TEXT NOT NULL,
    "valor" DECIMAL(18,2),
    "campo" TEXT,
    "origen_campo" TEXT,
    "llave" TEXT NOT NULL,
    "digitado" BOOLEAN NOT NULL DEFAULT false,
    "corregido" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "campo_declaracion_ica_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cargue_ica_cliente_id_anio_mes_corte_key" ON "cargue_ica"("cliente_id", "anio", "mes_corte");

-- CreateIndex
CREATE UNIQUE INDEX "cargue_ica_municipio_cargue_id_municipio_id_key" ON "cargue_ica_municipio"("cargue_id", "municipio_id");

-- CreateIndex
CREATE INDEX "declaracion_ica_cargada_cliente_id_anio_municipio_id_estado_idx" ON "declaracion_ica_cargada"("cliente_id", "anio", "municipio_id", "estado");

-- CreateIndex
CREATE INDEX "declaracion_ica_cargada_cliente_id_huella_sha256_idx" ON "declaracion_ica_cargada"("cliente_id", "huella_sha256");

-- CreateIndex
CREATE INDEX "campo_declaracion_ica_declaracion_id_idx" ON "campo_declaracion_ica"("declaracion_id");

-- AddForeignKey
ALTER TABLE "cargue_ica_municipio" ADD CONSTRAINT "cargue_ica_municipio_cargue_id_fkey" FOREIGN KEY ("cargue_id") REFERENCES "cargue_ica"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargue_ica_municipio" ADD CONSTRAINT "cargue_ica_municipio_municipio_id_fkey" FOREIGN KEY ("municipio_id") REFERENCES "municipio_ica"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "declaracion_ica_cargada" ADD CONSTRAINT "declaracion_ica_cargada_municipio_id_fkey" FOREIGN KEY ("municipio_id") REFERENCES "municipio_ica"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campo_declaracion_ica" ADD CONSTRAINT "campo_declaracion_ica_declaracion_id_fkey" FOREIGN KEY ("declaracion_id") REFERENCES "declaracion_ica_cargada"("id") ON DELETE CASCADE ON UPDATE CASCADE;
