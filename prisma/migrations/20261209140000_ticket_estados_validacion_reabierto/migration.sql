-- Dos estados nuevos en la mesa de ayuda:
--   "validacion_usuario": Xentria documento la solucion y quien reporto la
--     novedad debe probarla y confirmar si funciona.
--   "reabierto": quien la reporto la probo y sigue fallando; vuelve a Xentria.
-- La columna ya es TEXT; lo que hay que abrir son los dos CHECK que enumeran
-- los estados validos. "validacion_usuario" exige la respuesta oficial igual
-- que "resuelto": se entrega CON la explicacion de que se corrigio.
-- Aditiva: el codigo anterior nunca escribe estos estados.

ALTER TABLE "tickets_soporte"
  DROP CONSTRAINT IF EXISTS "tickets_soporte_estado_check";

ALTER TABLE "tickets_soporte"
  DROP CONSTRAINT IF EXISTS "tickets_soporte_resolucion_check";

ALTER TABLE "tickets_soporte"
  ADD CONSTRAINT "tickets_soporte_estado_check"
  CHECK ("estado" IN ('abierto', 'reabierto', 'en_evaluacion', 'en_proceso', 'validacion_usuario', 'resuelto', 'cerrado'));

ALTER TABLE "tickets_soporte"
  ADD CONSTRAINT "tickets_soporte_resolucion_check"
  CHECK (
    ("estado" IN ('abierto', 'reabierto', 'en_evaluacion', 'en_proceso', 'cerrado'))
    OR
    ("estado" IN ('validacion_usuario', 'resuelto') AND "solucion" IS NOT NULL AND "resuelto_en" IS NOT NULL)
  );
