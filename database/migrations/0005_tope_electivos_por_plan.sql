ALTER TABLE planes_estudio ADD COLUMN max_electivos_por_periodo INTEGER
  CHECK (max_electivos_por_periodo IS NULL OR max_electivos_por_periodo >= 0);

UPDATE planes_estudio SET max_electivos_por_periodo = 1
WHERE codigo = '2018-R' AND programa_id IN (
  SELECT p.id FROM programas p JOIN escuelas e ON e.id = p.escuela_id
  WHERE p.codigo = 'P-EPIS' AND e.codigo = 'EPIS'
);
