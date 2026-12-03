-- Nómina: declaración «el cliente NO tiene catálogo de conceptos», con justificación y aprobación del
-- gerente o el socio por un tiempo (3/Dic/2026, pedido del usuario). Solo crea la tabla: no toca datos.
CREATE TABLE "declaraciones_sin_catalogo_nomina" (
    "id" SERIAL NOT NULL,
    "cliente_id" INTEGER NOT NULL,
    "justificacion" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'pendiente',
    "declarado_por" TEXT,
    "declarado_por_id" INTEGER,
    "declarado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resuelto_por" TEXT,
    "resuelto_por_id" INTEGER,
    "resuelto_en" TIMESTAMPTZ(3),
    "nota_resolucion" TEXT,
    "vigente_desde" DATE,
    "vigente_hasta" DATE,

    CONSTRAINT "declaraciones_sin_catalogo_nomina_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "declaraciones_sin_catalogo_nomina_estado_check" CHECK ("estado" IN ('pendiente', 'aprobada', 'rechazada', 'retirada'))
);

CREATE INDEX "declaraciones_sin_catalogo_nomina_cliente_idx" ON "declaraciones_sin_catalogo_nomina"("cliente_id");

-- A lo sumo una declaración por aprobar en cada cliente.
CREATE UNIQUE INDEX "declaraciones_sin_catalogo_nomina_pendiente_unica" ON "declaraciones_sin_catalogo_nomina"("cliente_id") WHERE "estado" = 'pendiente';
