-- Autorizaciones de carné importadas de SIIGE por alumno y periodo.
ALTER TABLE perfil_academico_periodo ADD COLUMN carne_autorizado INTEGER NOT NULL DEFAULT 0
  CHECK (carne_autorizado IN (0, 1));

-- Sustituir solo el precio ficticio de las cuentas de demostración sin matrícula ni orden.
UPDATE pagos SET monto = 47.00
WHERE pasarela = 'SIMULADOR_BN_IZIPAY' AND monto = 120 AND codigo_operacion LIKE 'BN-2025-%'
  AND NOT EXISTS (SELECT 1 FROM matriculas m WHERE m.estudiante_id = pagos.estudiante_id AND m.periodo_id = pagos.periodo_id)
  AND NOT EXISTS (SELECT 1 FROM ordenes_pago o WHERE o.estudiante_id = pagos.estudiante_id AND o.periodo_id = pagos.periodo_id);
