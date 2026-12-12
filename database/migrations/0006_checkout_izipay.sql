-- Una reserva breve cubre la generación del token. Tras entregarlo, la
-- transacción queda vinculada a la orden hasta recibir su resultado firmado.
ALTER TABLE ordenes_pago ADD COLUMN checkout_reservado_hasta INTEGER;
