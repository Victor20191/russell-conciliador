-- AutoReteICA: «Reabrir» una declaración confirmada la devuelve a «Por confirmar» para corregirla. Se
-- guarda la última reapertura: quién, cuándo y por qué. Nulas en las que nunca se reabrieron.
ALTER TABLE "declaracion_ica_cargada" ADD COLUMN "reabierta_por" TEXT;
ALTER TABLE "declaracion_ica_cargada" ADD COLUMN "reabierta_por_id" INTEGER;
ALTER TABLE "declaracion_ica_cargada" ADD COLUMN "reabierta_en" TIMESTAMPTZ(3);
ALTER TABLE "declaracion_ica_cargada" ADD COLUMN "motivo_reapertura" TEXT;
