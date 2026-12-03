-- Días de vencimiento desde los que alertan las obligaciones del cliente en Cartera y CxP (3/Dic/2026,
-- pedido del usuario): cada cliente tiene los suyos. Todos los existentes y los nuevos nacen con 90.
ALTER TABLE "clientes" ADD COLUMN "dias_alerta_vencimiento" INTEGER NOT NULL DEFAULT 90;
