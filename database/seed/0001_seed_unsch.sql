-- Semilla sintetica reproducible del Prototipo UNSCH
-- Password comun de demostracion para todas las cuentas: Unsch2025!
-- Hash PBKDF2-SHA256 (100000 iteraciones)

-- 1. Estructura Institucional Configurable
INSERT OR IGNORE INTO facultades (id, codigo, nombre, activa) VALUES
  (1, 'FIMGC', 'Facultad de Ingeniería de Minas, Geología y Civil', 1),
  (2, 'FCEAC', 'Facultad de Ciencias Económicas, Administrativas y Contables', 1);

INSERT OR IGNORE INTO escuelas (id, facultad_id, codigo, codigo_numerico, nombre, prefijo_curso, duracion_anios, serie_maxima, activa) VALUES
  (1, 1, 'EPIS', '27', 'Escuela Profesional de Ingeniería de Sistemas', 'IS', 5, 500, 1),
  (2, 2, 'EPAE', '07', 'Escuela Profesional de Administración de Empresas', 'AD', 5, 500, 1);

INSERT OR IGNORE INTO programas (id, escuela_id, codigo, nombre, grado) VALUES
  (1, 1, 'P-EPIS', 'Ingeniería de Sistemas', 'Ingeniero de Sistemas'),
  (2, 2, 'P-EPAE', 'Administración de Empresas', 'Licenciado en Administración');

INSERT OR IGNORE INTO prefijos_escuela (prefijo, escuela_id, programa_id, descripcion, activo) VALUES
  ('27', 1, 1, 'Ingeniería de Sistemas', 1),
  ('07', 2, 2, 'Administración de Empresas', 1);

INSERT OR IGNORE INTO planes_estudio (id, programa_id, codigo, anio, creditos_regulares, creditos_excelencia, creditos_minimos, activo, max_electivos_por_periodo) VALUES
  (1, 1, '2018-R', 2018, 22, 26, 12, 1, 1),
  (2, 2, '2018-R', 2018, 22, 26, 12, 1, NULL);

-- 2. Periodos Academicos
INSERT OR IGNORE INTO periodos_academicos (id, codigo, nombre, fecha_inicio, fecha_fin, estado, fase) VALUES
  (1, '2024-II', 'Semestre Académico 2024-II', '2024-08-19', '2024-12-20', 'CERRADO', 'Finalizado'),
  (2, '2025-I', 'Semestre Académico 2025-I', '2025-03-17', '2025-07-18', 'ACTIVO', 'Fase Regular');

-- 3. Catalogo de Asignaturas
INSERT OR IGNORE INTO cursos (id, codigo, nombre, horas_teoria, horas_practica, horas_laboratorio, activo) VALUES
  (13, 'AD-201', 'Fundamentos de Administración', 2, 2, 0, 1),
  (14, 'AD-202', 'Contabilidad Gerencial', 2, 2, 0, 1);

-- 4. Cursos dentro de Planes de Estudio (Series UNSCH 100-700)
INSERT OR IGNORE INTO plan_cursos (id, plan_id, curso_id, ciclo, serie, paridad_semestre, creditos, tipo, ubicacion_confirmada) VALUES
  (13, 2, 13, 3, 200, 'IMPAR', 4, 'OBLIGATORIO', 0),
  (14, 2, 14, 4, 200, 'PAR',   4, 'OBLIGATORIO', 0);

-- 6. Secciones del Periodo 2025-I (id = 2) aisladas por Escuela Profesional
INSERT OR IGNORE INTO secciones (id, curso_id, periodo_id, escuela_id, codigo_seccion, docente, aula, capacidad_maxima, vacantes_ocupadas, activa) VALUES
  (13, 13, 2, 2, 'A', 'Mg. César Huerta Medina',    'Pab. Económicas E-101',40, 12, 1), -- AD-201 A
  (14, 14, 2, 2, 'A', 'Mg. Rosa Quispe Contreras',  'Pab. Económicas E-102',40, 10, 1); -- AD-202 A

-- 7. Horarios de Secciones (Tipologia: TEORIA, PRACTICA, LABORATORIO, TALLER)
INSERT OR IGNORE INTO horarios (id, seccion_id, dia_semana, hora_inicio, hora_fin, tipo_sesion, aula_detalle) VALUES
  (23, 13, 'LUNES',     '08:00', '10:00', 'TEORIA',      'Aula E-101'),
  (24, 13, 'MIERCOLES', '08:00', '10:00', 'PRACTICA',    'Aula E-101'),
  (25, 14, 'MARTES',    '08:00', '10:00', 'TEORIA',      'Aula E-102'),
  (26, 14, 'JUEVES',    '08:00', '10:00', 'PRACTICA',    'Aula E-102');

-- 8. Usuarios Principales de Demostracion (Password: Unsch2025!)
-- Formato oficial de codigo estudiantil UNSCH (8 digitos): XX (escuela) + YY (anio ingreso) + NNNN (correlativo)
INSERT OR IGNORE INTO usuarios (id, username, email, password_hash, rol, nombre_completo, activo) VALUES
  (1, 'admin.oti', 'oti.admin@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ADMIN',      'Ing. Roberto Cárdenas Huamán', 1),
  (2, '27220452',  '27220452@unsch.edu.pe',  'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Jhon Quispe Huamán', 1),
  (3, '27200108',  '27200108@unsch.edu.pe',  'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'María Flores Ayacucho', 1),
  (4, '27220890',  '27220890@unsch.edu.pe',  'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Carlos Mendoza Palomino', 1),
  (5, '07230315',  '07230315@unsch.edu.pe',  'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Lucía Paredes Ñahui', 1);

-- 9. Perfiles Base de Estudiantes Demo (27220452 y 27220890 comparten cohorte 2022 EPIS pero cursan ciclos distintos en 2025-I)
INSERT OR IGNORE INTO estudiantes (id, usuario_id, codigo_estudiante, dni, programa_id, plan_id, anio_ingreso, periodo_ingreso, ciclo_actual, serie_actual, promedio_ponderado, condicion_academica) VALUES
  (1, 2, '27220452', '72458912', 1, 1, 2022, '2022-I', 7, 400, 13.85, 'REGULAR'),
  (2, 3, '27200108', '71894523', 1, 1, 2020, '2020-I', 7, 400, 15.80, 'TERCIO_SUPERIOR'),
  (3, 4, '27220890', '73561290', 1, 1, 2022, '2022-I', 6, 300, 12.60, 'REGULAR'),
  (4, 5, '07230315', '74128901', 2, 2, 2023, '2023-I', 4, 200, 14.10, 'REGULAR');

-- 9b. Progresion Academica por Periodo (RF-24 / CA-20)
INSERT OR IGNORE INTO perfil_academico_periodo (estudiante_id, periodo_id, plan_id, serie, ciclo, condicion_academica) VALUES
  (1, 2, 1, 400, 7, 'REGULAR'),
  (2, 2, 1, 400, 7, 'TERCIO_SUPERIOR'),
  (3, 2, 1, 300, 6, 'REGULAR'),
  (4, 2, 2, 200, 4, 'REGULAR');

-- 11. Pagos de Estudiantes Demo (Periodo 2025-I)
INSERT OR IGNORE INTO pagos (estudiante_id, periodo_id, codigo_operacion, concepto, monto, estado, pasarela) VALUES
  (1, 2, 'BN-2025-001042', 'Derecho de Matrícula Regular Pregrado 2025-I', 120.00, 'APROBADO',  'SIMULADOR_BN_IZIPAY'),
  (2, 2, 'BN-2025-000819', 'Derecho de Matrícula Regular Pregrado 2025-I', 120.00, 'APROBADO',  'SIMULADOR_BN_IZIPAY'),
  (3, 2, 'BN-2025-002310', 'Derecho de Matrícula Regular Pregrado 2025-I', 120.00, 'PENDIENTE', 'SIMULADOR_BN_IZIPAY'),
  (4, 2, 'BN-2025-003011', 'Derecho de Matrícula Regular Pregrado 2025-I', 120.00, 'APROBADO',  'SIMULADOR_BN_IZIPAY');

-- 12. 25 Estudiantes Sinteticos para Pruebas de Carga y Concurrencia k6 (est.carga01 .. est.carga25)
INSERT OR IGNORE INTO usuarios (id, username, email, password_hash, rol, nombre_completo, activo) VALUES
  (101, 'est.carga01', 'carga01@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 01', 1),
  (102, 'est.carga02', 'carga02@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 02', 1),
  (103, 'est.carga03', 'carga03@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 03', 1),
  (104, 'est.carga04', 'carga04@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 04', 1),
  (105, 'est.carga05', 'carga05@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 05', 1),
  (106, 'est.carga06', 'carga06@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 06', 1),
  (107, 'est.carga07', 'carga07@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 07', 1),
  (108, 'est.carga08', 'carga08@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 08', 1),
  (109, 'est.carga09', 'carga09@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 09', 1),
  (110, 'est.carga10', 'carga10@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 10', 1),
  (111, 'est.carga11', 'carga11@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 11', 1),
  (112, 'est.carga12', 'carga12@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 12', 1),
  (113, 'est.carga13', 'carga13@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 13', 1),
  (114, 'est.carga14', 'carga14@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 14', 1),
  (115, 'est.carga15', 'carga15@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 15', 1),
  (116, 'est.carga16', 'carga16@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 16', 1),
  (117, 'est.carga17', 'carga17@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 17', 1),
  (118, 'est.carga18', 'carga18@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 18', 1),
  (119, 'est.carga19', 'carga19@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 19', 1),
  (120, 'est.carga20', 'carga20@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 20', 1),
  (121, 'est.carga21', 'carga21@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 21', 1),
  (122, 'est.carga22', 'carga22@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 22', 1),
  (123, 'est.carga23', 'carga23@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 23', 1),
  (124, 'est.carga24', 'carga24@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 24', 1),
  (125, 'est.carga25', 'carga25@unsch.edu.pe', 'pbkdf2_sha256$100000$756e7363685f323032355f73616c745f3031$69ebfd11ef39c256ff563a8fbc20e2e6b6cf8e55abf2e6be919ce3b008c8162b', 'ESTUDIANTE', 'Estudiante Carga 25', 1);

INSERT OR IGNORE INTO estudiantes (id, usuario_id, codigo_estudiante, dni, programa_id, plan_id, anio_ingreso, periodo_ingreso, ciclo_actual, serie_actual, promedio_ponderado, condicion_academica) VALUES
  (101, 101, '27229001', '79000001', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (102, 102, '27229002', '79000002', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (103, 103, '27229003', '79000003', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (104, 104, '27229004', '79000004', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (105, 105, '27229005', '79000005', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (106, 106, '27229006', '79000006', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (107, 107, '27229007', '79000007', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (108, 108, '27229008', '79000008', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (109, 109, '27229009', '79000009', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (110, 110, '27229010', '79000010', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (111, 111, '27229011', '79000011', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (112, 112, '27229012', '79000012', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (113, 113, '27229013', '79000013', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (114, 114, '27229014', '79000014', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (115, 115, '27229015', '79000015', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (116, 116, '27229016', '79000016', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (117, 117, '27229017', '79000017', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (118, 118, '27229018', '79000018', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (119, 119, '27229019', '79000019', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (120, 120, '27229020', '79000020', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (121, 121, '27229021', '79000021', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (122, 122, '27229022', '79000022', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (123, 123, '27229023', '79000023', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (124, 124, '27229024', '79000024', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR'),
  (125, 125, '27229025', '79000025', 1, 1, 2022, '2022-I', 7, 400, 13.5, 'REGULAR');

INSERT OR IGNORE INTO perfil_academico_periodo (estudiante_id, periodo_id, plan_id, serie, ciclo, condicion_academica) VALUES
  (101, 2, 1, 400, 7, 'REGULAR'), (102, 2, 1, 400, 7, 'REGULAR'), (103, 2, 1, 400, 7, 'REGULAR'),
  (104, 2, 1, 400, 7, 'REGULAR'), (105, 2, 1, 400, 7, 'REGULAR'), (106, 2, 1, 400, 7, 'REGULAR'),
  (107, 2, 1, 400, 7, 'REGULAR'), (108, 2, 1, 400, 7, 'REGULAR'), (109, 2, 1, 400, 7, 'REGULAR'),
  (110, 2, 1, 400, 7, 'REGULAR'), (111, 2, 1, 400, 7, 'REGULAR'), (112, 2, 1, 400, 7, 'REGULAR'),
  (113, 2, 1, 400, 7, 'REGULAR'), (114, 2, 1, 400, 7, 'REGULAR'), (115, 2, 1, 400, 7, 'REGULAR'),
  (116, 2, 1, 400, 7, 'REGULAR'), (117, 2, 1, 400, 7, 'REGULAR'), (118, 2, 1, 400, 7, 'REGULAR'),
  (119, 2, 1, 400, 7, 'REGULAR'), (120, 2, 1, 400, 7, 'REGULAR'), (121, 2, 1, 400, 7, 'REGULAR'),
  (122, 2, 1, 400, 7, 'REGULAR'), (123, 2, 1, 400, 7, 'REGULAR'), (124, 2, 1, 400, 7, 'REGULAR'),
  (125, 2, 1, 400, 7, 'REGULAR');

INSERT OR IGNORE INTO pagos (estudiante_id, periodo_id, codigo_operacion, concepto, monto, estado, pasarela) VALUES
  (101, 2, 'BN-2025-90001', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (102, 2, 'BN-2025-90002', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (103, 2, 'BN-2025-90003', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (104, 2, 'BN-2025-90004', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (105, 2, 'BN-2025-90005', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (106, 2, 'BN-2025-90006', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (107, 2, 'BN-2025-90007', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (108, 2, 'BN-2025-90008', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (109, 2, 'BN-2025-90009', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (110, 2, 'BN-2025-90010', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (111, 2, 'BN-2025-90011', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (112, 2, 'BN-2025-90012', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (113, 2, 'BN-2025-90013', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (114, 2, 'BN-2025-90014', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (115, 2, 'BN-2025-90015', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (116, 2, 'BN-2025-90016', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (117, 2, 'BN-2025-90017', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (118, 2, 'BN-2025-90018', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (119, 2, 'BN-2025-90019', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (120, 2, 'BN-2025-90020', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (121, 2, 'BN-2025-90021', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (122, 2, 'BN-2025-90022', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (123, 2, 'BN-2025-90023', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (124, 2, 'BN-2025-90024', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY'),
  (125, 2, 'BN-2025-90025', 'Derecho de Matrícula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY');

-- Evento inicial en auditoria
INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, resultado, detalle_json, ip_origen)
VALUES (1, 'SEED_INICIAL', 'periodos_academicos', '2025-I', 'EXITO', '{"mensaje":"Semilla institucional UNSCH aplicada"}', '127.0.0.1');

-- Cronograma y publicación explícitos para la demostración local.
INSERT OR IGNORE INTO ventanas_matricula (periodo_id, condicion_academica, cohorte, inicio_iso, cierre_iso, habilitada_oti)
VALUES
  (2, 'REGULAR', 'REGULAR', '2025-03-17T08:00:00-05:00', '2099-12-31T23:59:59-05:00', 1),
  (2, 'TERCIO_SUPERIOR', 'REGULAR', '2025-03-17T08:00:00-05:00', '2099-12-31T23:59:59-05:00', 1);

INSERT OR IGNORE INTO bloques_oferta (periodo_id, escuela_id, plan_id, serie, paridad_semestre, cohorte, estado, electivos_ids_json, publicado_at)
VALUES
  (2, 1, 1, 300, 'IMPAR', 'REGULAR', 'PUBLICADO', '[]', '2025-03-17T08:00:00-05:00'),
  (2, 1, 1, 400, 'IMPAR', 'REGULAR', 'PUBLICADO', '[]', '2025-03-17T08:00:00-05:00'),
  (2, 2, 2, 200, 'IMPAR', 'REGULAR', 'PUBLICADO', '[]', '2025-03-17T08:00:00-05:00');

UPDATE perfil_academico_periodo SET invicto_acreditado = 1 WHERE estudiante_id = 2 AND periodo_id = 2;
UPDATE perfil_academico_periodo SET creditos_obligatorios = 19 WHERE estudiante_id = 1 AND periodo_id = 2;
INSERT INTO politicas_academicas (periodo_id, plan_id, condicion_academica, max_creditos, version, vigente)
SELECT 2, 1, 'TERCIO_SUPERIOR', 26, 1, 1
WHERE NOT EXISTS (
  SELECT 1 FROM politicas_academicas WHERE periodo_id = 2 AND plan_id = 1 AND condicion_academica = 'TERCIO_SUPERIOR'
);
