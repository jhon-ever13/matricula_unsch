-- Las siglas de la primera demostración no forman parte de la malla 2018-R.
CREATE TABLE epis_2018r_cursos_demo_anteriores (
  codigo TEXT PRIMARY KEY
);

INSERT INTO epis_2018r_cursos_demo_anteriores (codigo) VALUES
  ('IS-301'), ('IS-302'), ('IS-303'), ('IS-341'),
  ('IS-401'), ('IS-402'), ('IS-403'), ('IS-404'),
  ('IS-405'), ('IS-406'), ('IS-407'), ('IS-408');

-- Retira las asignaciones de la malla. Las filas de cursos se conservan para
-- preservar el Kardex, los detalles inscritos y las constancias anteriores.
DELETE FROM plan_cursos
WHERE plan_id IN (
  SELECT pe.id FROM planes_estudio pe
  JOIN programas p ON p.id = pe.programa_id
  JOIN escuelas e ON e.id = p.escuela_id
  WHERE e.codigo = 'EPIS' AND p.codigo = 'P-EPIS' AND pe.codigo = '2018-R'
)
AND curso_id IN (
  SELECT c.id FROM cursos c JOIN epis_2018r_cursos_demo_anteriores d ON d.codigo = c.codigo
);

UPDATE cursos SET activo = 0
WHERE codigo IN (SELECT codigo FROM epis_2018r_cursos_demo_anteriores)
  AND NOT EXISTS (SELECT 1 FROM plan_cursos pc WHERE pc.curso_id = cursos.id)
  AND NOT EXISTS (SELECT 1 FROM prerrequisitos pr WHERE pr.curso_requisito_id = cursos.id);

UPDATE secciones SET activa = 0
WHERE escuela_id IN (SELECT id FROM escuelas WHERE codigo = 'EPIS')
  AND periodo_id IN (SELECT id FROM periodos_academicos WHERE estado <> 'CERRADO')
  AND curso_id IN (
    SELECT c.id FROM cursos c JOIN epis_2018r_cursos_demo_anteriores d ON d.codigo = c.codigo
  )
  AND NOT EXISTS (
    SELECT 1 FROM plan_cursos pc
    JOIN planes_estudio pe ON pe.id = pc.plan_id
    JOIN programas p ON p.id = pe.programa_id
    WHERE pc.curso_id = secciones.curso_id AND p.escuela_id = secciones.escuela_id AND pe.activo = 1
  );

UPDATE bloques_oferta
SET electivos_ids_json = (
  SELECT json_group_array(value) FROM json_each(bloques_oferta.electivos_ids_json) AS electivo
  WHERE NOT EXISTS (
    SELECT 1 FROM cursos c JOIN epis_2018r_cursos_demo_anteriores d ON d.codigo = c.codigo
    WHERE c.id = electivo.value
  )
),
version = version + 1,
updated_at = datetime('now')
WHERE plan_id IN (
  SELECT pe.id FROM planes_estudio pe
  JOIN programas p ON p.id = pe.programa_id
  JOIN escuelas e ON e.id = p.escuela_id
  WHERE e.codigo = 'EPIS' AND p.codigo = 'P-EPIS' AND pe.codigo = '2018-R'
)
AND periodo_id IN (SELECT id FROM periodos_academicos WHERE estado <> 'CERRADO')
AND EXISTS (
  SELECT 1 FROM json_each(bloques_oferta.electivos_ids_json) AS electivo
  JOIN cursos c ON c.id = electivo.value
  JOIN epis_2018r_cursos_demo_anteriores d ON d.codigo = c.codigo
);

DROP TABLE epis_2018r_cursos_demo_anteriores;
