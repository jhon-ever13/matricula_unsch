-- Datos sintéticos para practicar la matrícula en EPIS 2018-R.
-- Las secciones usan las siglas de la malla y el historial de prueba se crea
-- con esas mismas siglas. Esta carga no convierte actas de otros catálogos.

WITH secciones_demo(id, sigla, grupo, docente, aula, capacidad, ocupadas, activa) AS (
  VALUES
  (1, 'IS-382', 'A', 'Mg. Elena Mendoza Soto',     'Pab. Sistemas Lab-02', 30, 12, 1),
  (2, 'IS-489', 'A', 'Dr. Víctor Chávez Quispe',   'Pab. Sistemas S-304',  30, 15, 1),
  (3, 'IS-489', 'B', 'Dr. Víctor Chávez Quispe',   'Pab. Sistemas S-305',  20, 20, 1),
  (4, 'IS-483', 'A', 'Ing. Sofía Huamán Prado',    'Pab. Sistemas S-202',  25, 10, 1),
  (5, 'IS-385', 'A', 'Ing. Mario Palomino Vega',   'Pab. Redes R-101',     28, 14, 1),
  (6, 'IS-481', 'A', 'Mg. Lucía Ramos Ayala',      'Pab. Sistemas S-104',  30, 8,  1),
  (7, 'IS-481', 'B', 'Mg. Lucía Ramos Ayala',      'Pab. Sistemas S-105',  30, 6,  1),
  (8, 'IS-486', 'A', 'Dr. Andrés Bellido Torres',  'Pab. Sistemas S-301',  25, 5,  1),
  (9, 'DE-481', 'U', 'Ing. Raúl Gálvez Cárdenas',  'Auditorio Sistemas',   35, 11, 1),
  (10, 'IS-487', 'A', 'Ing. Karla Paredes Ochoa',   'Lab Ciberseguridad',   25, 10, 1),
  (11, 'IS-480', 'A', 'Mg. Patricia Vargas León',   'Pab. Sistemas S-302',  30, 9,  1),
  (12, 'IS-480', 'K', 'Mg. Patricia Vargas León',   'Lab Cómputo K6',        5, 0,  1)
)
INSERT OR IGNORE INTO secciones
  (id, curso_id, periodo_id, escuela_id, codigo_seccion, docente, aula, capacidad_maxima, vacantes_ocupadas, activa)
SELECT CASE WHEN EXISTS (SELECT 1 FROM secciones x WHERE x.id = d.id) THEN NULL ELSE d.id END,
       c.id, pa.id, e.id, d.grupo, d.docente, d.aula, d.capacidad, d.ocupadas, d.activa
FROM secciones_demo d
JOIN cursos c ON c.codigo = d.sigla
JOIN escuelas e ON e.codigo = 'EPIS'
JOIN periodos_academicos pa ON pa.codigo = '2025-I'
WHERE NOT EXISTS (
  SELECT 1 FROM secciones x
  WHERE x.curso_id = c.id AND x.periodo_id = pa.id AND x.escuela_id = e.id AND x.codigo_seccion = d.grupo
)
ORDER BY d.id;

WITH secciones_demo(id, sigla, grupo) AS (
  VALUES
  (1, 'IS-382', 'A'),
  (2, 'IS-489', 'A'),
  (3, 'IS-489', 'B'),
  (4, 'IS-483', 'A'),
  (5, 'IS-385', 'A'),
  (6, 'IS-481', 'A'),
  (7, 'IS-481', 'B'),
  (8, 'IS-486', 'A'),
  (9, 'DE-481', 'U'),
  (10, 'IS-487', 'A'),
  (11, 'IS-480', 'A'),
  (12, 'IS-480', 'K')
),
horarios_demo(orden, seccion_demo_id, dia, inicio, fin, tipo, aula) AS (
  VALUES
  (1,  1,  'LUNES',     '07:00', '09:00', 'TEORIA',      'Aula S-201'),
  (2,  1,  'MIERCOLES', '07:00', '09:00', 'LABORATORIO', 'Lab Cómputo 02'),
  (3,  2,  'MARTES',    '08:00', '10:00', 'TEORIA',      'Aula S-304'),
  (4,  2,  'JUEVES',    '08:00', '10:00', 'LABORATORIO', 'Lab Arquitectura 01'),
  (5,  3,  'LUNES',     '14:00', '16:00', 'TEORIA',      'Aula S-305'),
  (6,  3,  'VIERNES',   '14:00', '16:00', 'PRACTICA',    'Aula S-305'),
  (7,  4,  'LUNES',     '09:00', '11:00', 'TEORIA',      'Aula S-202'),
  (8,  4,  'MIERCOLES', '09:00', '11:00', 'LABORATORIO', 'Lab IA-01'),
  (9,  5,  'MARTES',    '10:00', '12:00', 'TEORIA',      'Aula R-101'),
  (10, 5,  'JUEVES',    '10:00', '12:00', 'LABORATORIO', 'Lab Redes Cisco'),
  (11, 6,  'LUNES',     '09:30', '11:30', 'TEORIA',      'Aula S-104'),
  (12, 6,  'VIERNES',   '08:00', '10:00', 'PRACTICA',    'Aula S-104'),
  (13, 7,  'VIERNES',   '10:00', '12:00', 'TEORIA',      'Aula S-105'),
  (14, 7,  'VIERNES',   '12:00', '13:00', 'PRACTICA',    'Aula S-105'),
  (15, 8,  'MIERCOLES', '14:00', '16:00', 'TEORIA',      'Aula S-301'),
  (16, 8,  'JUEVES',    '14:00', '16:00', 'LABORATORIO', 'Lab Distribuidos'),
  (17, 9,  'SABADO',    '08:00', '12:00', 'TALLER',      'Taller Sabatino EPIS'),
  (18, 10, 'JUEVES',    '16:00', '18:00', 'TEORIA',      'Aula S-208'),
  (19, 10, 'VIERNES',   '16:00', '18:00', 'LABORATORIO', 'Lab Ciberseguridad'),
  (20, 11, 'MIERCOLES', '16:00', '18:00', 'TEORIA',      'Aula S-302'),
  (21, 11, 'VIERNES',   '18:00', '20:00', 'PRACTICA',    'Aula S-302'),
  (22, 12, 'SABADO',    '14:00', '17:00', 'LABORATORIO', 'Lab Cómputo K6')
)
INSERT INTO horarios (seccion_id, dia_semana, hora_inicio, hora_fin, tipo_sesion, aula_detalle)
SELECT s.id, h.dia, h.inicio, h.fin, h.tipo, h.aula
FROM horarios_demo h
JOIN secciones_demo d ON d.id = h.seccion_demo_id
JOIN cursos c ON c.codigo = d.sigla
JOIN escuelas e ON e.codigo = 'EPIS'
JOIN periodos_academicos pa ON pa.codigo = '2025-I'
JOIN secciones s ON s.curso_id = c.id AND s.periodo_id = pa.id
                AND s.escuela_id = e.id AND s.codigo_seccion = d.grupo
WHERE NOT EXISTS (SELECT 1 FROM horarios previo WHERE previo.seccion_id = s.id)
ORDER BY h.orden;

WITH actas_demo(estudiante_id, sigla, periodo, nota, estado) AS (
  VALUES
    (1, 'IS-382', '2023-II', 9, 'DEFINITIVO'),
    (1, 'IS-382', '2024-I', 14, 'DEFINITIVO'),
    (1, 'IS-388', '2024-II', 14, 'DEFINITIVO'),
    (1, 'ES-282', '2024-I', 15, 'DEFINITIVO'),
    (1, 'IS-485', '2024-II', 13, 'PROVISIONAL'),
    (2, 'IS-382', '2024-I', 16, 'DEFINITIVO'),
    (2, 'IS-388', '2024-I', 16.5, 'DEFINITIVO'),
    (2, 'ES-282', '2024-I', 16, 'DEFINITIVO'),
    (2, 'IS-485', '2024-II', 16, 'DEFINITIVO'),
    (3, 'IS-381', '2024-I', 13, 'DEFINITIVO'),
    (3, 'MA-282', '2024-II', 12.5, 'DEFINITIVO'),
    (3, 'ES-282', '2024-II', 13, 'DEFINITIVO')
)
INSERT OR IGNORE INTO kardex_aprobados (estudiante_id, curso_id, periodo_codigo, nota, estado_acta, plan_id)
SELECT e.id, c.id, d.periodo, d.nota, d.estado, e.plan_id
FROM actas_demo d
JOIN estudiantes e ON e.id = d.estudiante_id
  AND e.codigo_estudiante IN ('27220452', '27200108', '27220890')
JOIN cursos c ON c.codigo = d.sigla
JOIN plan_cursos pc ON pc.plan_id = e.plan_id AND pc.curso_id = c.id;
