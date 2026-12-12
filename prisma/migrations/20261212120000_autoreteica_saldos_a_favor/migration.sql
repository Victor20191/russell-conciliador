-- AutoReteICA: los campos 9 (saldo a favor del período anterior, resta) y 14 (saldo a favor de esta
-- declaración, no entra en la suma). Nulos en lo ya confirmado: allí ese saldo quedó en «Otro valor
-- que resta» o en «No se usa».
ALTER TABLE "declaracion_ica_cargada" ADD COLUMN "saldo_favor_anterior" DECIMAL(18,2);
ALTER TABLE "declaracion_ica_cargada" ADD COLUMN "saldo_a_favor" DECIMAL(18,2);
