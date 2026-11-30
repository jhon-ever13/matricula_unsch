-- Migracion 0001: Esquema Relacional del Sistema de Matricula UNSCH (Cloudflare D1 / SQLite)
-- Nota D1: No utilizar BEGIN TRANSACTION ni COMMIT explicitos dentro de migraciones SQL.

PRAGMA foreign_keys = ON;

-- 1. Facultades
CREATE TABLE IF NOT EXISTS facultades (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  activa INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1))
);

-- 2. Escuelas Profesionales
CREATE TABLE IF NOT EXISTS escuelas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  facultad_id INTEGER NOT NULL REFERENCES facultades(id) ON DELETE RESTRICT,
  codigo TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  prefijo_curso TEXT NOT NULL DEFAULT 'GN',
  duracion_anios INTEGER NOT NULL DEFAULT 5 CHECK (duracion_anios BETWEEN 5 AND 7),
  serie_maxima INTEGER NOT NULL DEFAULT 500 CHECK (serie_maxima IN (500, 600, 700)),
  activa INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1))
);

-- 3. Programas / Especialidades
CREATE TABLE IF NOT EXISTS programas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  escuela_id INTEGER NOT NULL REFERENCES escuelas(id) ON DELETE RESTRICT,
  codigo TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  grado TEXT NOT NULL
);

-- 4. Planes de Estudio
CREATE TABLE IF NOT EXISTS planes_estudio (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  programa_id INTEGER NOT NULL REFERENCES programas(id) ON DELETE RESTRICT,
  codigo TEXT NOT NULL,
  anio INTEGER NOT NULL,
  creditos_regulares INTEGER NOT NULL DEFAULT 22 CHECK (creditos_regulares > 0),
  creditos_excelencia INTEGER NOT NULL DEFAULT 26 CHECK (creditos_excelencia >= creditos_regulares),
  creditos_minimos INTEGER NOT NULL DEFAULT 12 CHECK (creditos_minimos >= 0),
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  UNIQUE (programa_id, codigo)
);

-- 5. Catalogo de Cursos
CREATE TABLE IF NOT EXISTS cursos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  horas_teoria INTEGER NOT NULL DEFAULT 2 CHECK (horas_teoria >= 0),
  horas_practica INTEGER NOT NULL DEFAULT 2 CHECK (horas_practica >= 0),
  horas_laboratorio INTEGER NOT NULL DEFAULT 0 CHECK (horas_laboratorio >= 0),
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1))
);

-- 6. Cursos por Plan de Estudios (Series UNSCH 100-700 Impar/Par)
CREATE TABLE IF NOT EXISTS plan_cursos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id INTEGER NOT NULL REFERENCES planes_estudio(id) ON DELETE CASCADE,
  curso_id INTEGER NOT NULL REFERENCES cursos(id) ON DELETE CASCADE,
  nombre_asignatura TEXT,
  ciclo INTEGER NOT NULL CHECK (ciclo BETWEEN 1 AND 14),
  serie INTEGER NOT NULL DEFAULT 100 CHECK (serie IN (100, 200, 300, 400, 500, 600, 700)),
  paridad_semestre TEXT NOT NULL DEFAULT 'IMPAR' CHECK (paridad_semestre IN ('IMPAR', 'PAR')),
  creditos INTEGER NOT NULL CHECK (creditos >= 0 AND creditos <= 24),
  tipo TEXT NOT NULL DEFAULT 'OBLIGATORIO' CHECK (tipo IN ('OBLIGATORIO', 'ELECTIVO')),
  UNIQUE (plan_id, curso_id)
);

-- 7. Prerrequisitos entre Asignaturas del Plan
CREATE TABLE IF NOT EXISTS prerrequisitos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_curso_id INTEGER NOT NULL REFERENCES plan_cursos(id) ON DELETE CASCADE,
  curso_requisito_id INTEGER NOT NULL REFERENCES cursos(id) ON DELETE CASCADE,
  nota_minima REAL NOT NULL DEFAULT 11.0 CHECK (nota_minima >= 0 AND nota_minima <= 20),
  UNIQUE (plan_curso_id, curso_requisito_id)
);

-- 8. Periodos Academicos
CREATE TABLE IF NOT EXISTS periodos_academicos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  fecha_inicio TEXT NOT NULL,
  fecha_fin TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'PLANIFICADO' CHECK (estado IN ('PLANIFICADO', 'ACTIVO', 'CERRADO')),
  fase TEXT NOT NULL DEFAULT 'Fase Regular'
);

-- 9. Usuarios del Sistema
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('ESTUDIANTE', 'ADMIN')),
  nombre_completo TEXT NOT NULL,
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 10. Perfil Academico de Estudiantes
CREATE TABLE IF NOT EXISTS estudiantes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL UNIQUE REFERENCES usuarios(id) ON DELETE CASCADE,
  codigo_estudiante TEXT NOT NULL UNIQUE,
  dni TEXT NOT NULL UNIQUE,
  programa_id INTEGER NOT NULL REFERENCES programas(id) ON DELETE RESTRICT,
  plan_id INTEGER NOT NULL REFERENCES planes_estudio(id) ON DELETE RESTRICT,
  ciclo_actual INTEGER NOT NULL DEFAULT 1 CHECK (ciclo_actual BETWEEN 1 AND 14),
  serie_actual INTEGER NOT NULL DEFAULT 100 CHECK (serie_actual IN (100, 200, 300, 400, 500, 600, 700)),
  promedio_ponderado REAL NOT NULL DEFAULT 12.0 CHECK (promedio_ponderado >= 0 AND promedio_ponderado <= 20),
  condicion_academica TEXT NOT NULL DEFAULT 'REGULAR' CHECK (condicion_academica IN ('REGULAR', 'TERCIO_SUPERIOR', 'OBSERVADO'))
);

-- 11. Kardex de Cursos Aprobados
CREATE TABLE IF NOT EXISTS kardex_aprobados (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  estudiante_id INTEGER NOT NULL REFERENCES estudiantes(id) ON DELETE CASCADE,
  curso_id INTEGER NOT NULL REFERENCES cursos(id) ON DELETE RESTRICT,
  periodo_codigo TEXT NOT NULL,
  nota REAL NOT NULL CHECK (nota >= 11 AND nota <= 20),
  UNIQUE (estudiante_id, curso_id)
);

-- 12. Secciones Ofertadas por Periodo y Escuela (Control Estricto de Vacantes)
CREATE TABLE IF NOT EXISTS secciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  curso_id INTEGER NOT NULL REFERENCES cursos(id) ON DELETE RESTRICT,
  periodo_id INTEGER NOT NULL REFERENCES periodos_academicos(id) ON DELETE RESTRICT,
  escuela_id INTEGER REFERENCES escuelas(id) ON DELETE RESTRICT,
  codigo_seccion TEXT NOT NULL,
  docente TEXT NOT NULL,
  aula TEXT NOT NULL,
  capacidad_maxima INTEGER NOT NULL CHECK (capacidad_maxima > 0),
  vacantes_ocupadas INTEGER NOT NULL DEFAULT 0 CHECK (vacantes_ocupadas >= 0 AND vacantes_ocupadas <= capacidad_maxima),
  activa INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
  UNIQUE (curso_id, periodo_id, escuela_id, codigo_seccion)
);

-- 13. Horarios Detallados por Seccion
CREATE TABLE IF NOT EXISTS horarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seccion_id INTEGER NOT NULL REFERENCES secciones(id) ON DELETE CASCADE,
  dia_semana TEXT NOT NULL CHECK (dia_semana IN ('LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO')),
  hora_inicio TEXT NOT NULL,
  hora_fin TEXT NOT NULL,
  tipo_sesion TEXT NOT NULL CHECK (tipo_sesion IN ('TEORIA', 'PRACTICA', 'LABORATORIO', 'TALLER')),
  aula_detalle TEXT NOT NULL
);

-- 14. Obligaciones y Estados de Pago
CREATE TABLE IF NOT EXISTS pagos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  estudiante_id INTEGER NOT NULL REFERENCES estudiantes(id) ON DELETE CASCADE,
  periodo_id INTEGER NOT NULL REFERENCES periodos_academicos(id) ON DELETE RESTRICT,
  codigo_operacion TEXT NOT NULL UNIQUE,
  concepto TEXT NOT NULL,
  monto REAL NOT NULL CHECK (monto >= 0),
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE', 'APROBADO', 'RECHAZADO')),
  pasarela TEXT NOT NULL DEFAULT 'SIMULADOR_BN_IZIPAY',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (estudiante_id, periodo_id)
);

-- 15. Cabecera de Matricula Confirmada
CREATE TABLE IF NOT EXISTS matriculas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo_verificacion TEXT NOT NULL UNIQUE,
  estudiante_id INTEGER NOT NULL REFERENCES estudiantes(id) ON DELETE RESTRICT,
  periodo_id INTEGER NOT NULL REFERENCES periodos_academicos(id) ON DELETE RESTRICT,
  estado TEXT NOT NULL DEFAULT 'CONFIRMADA' CHECK (estado IN ('CONFIRMADA', 'ANULADA')),
  total_creditos INTEGER NOT NULL CHECK (total_creditos > 0),
  idempotency_key TEXT NOT NULL,
  selection_fingerprint TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (estudiante_id, periodo_id),
  UNIQUE (estudiante_id, periodo_id, idempotency_key)
);

-- 16. Detalle de Secciones Matriculadas
CREATE TABLE IF NOT EXISTS detalle_matricula (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  matricula_id INTEGER NOT NULL REFERENCES matriculas(id) ON DELETE CASCADE,
  seccion_id INTEGER NOT NULL REFERENCES secciones(id) ON DELETE RESTRICT,
  creditos INTEGER NOT NULL CHECK (creditos >= 0),
  vez_matricula INTEGER NOT NULL DEFAULT 1 CHECK (vez_matricula >= 1),
  UNIQUE (matricula_id, seccion_id)
);

-- 17. Bitacora de Auditoria de Operaciones Criticas
CREATE TABLE IF NOT EXISTS auditoria (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  accion TEXT NOT NULL,
  entidad TEXT NOT NULL,
  entidad_id TEXT,
  resultado TEXT NOT NULL CHECK (resultado IN ('EXITO', 'RECHAZO', 'ERROR')),
  detalle_json TEXT NOT NULL DEFAULT '{}',
  ip_origen TEXT NOT NULL DEFAULT '127.0.0.1',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 18. Sesiones Revocadas (Control de revocacion JWT en Logout)
CREATE TABLE IF NOT EXISTS sesiones_revocadas (
  jti TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  revoked_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 19. Ordenes de Pago (Contratos Izipay Sandbox y Simulador, sin datos de tarjeta)
CREATE TABLE IF NOT EXISTS ordenes_pago (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_number TEXT NOT NULL UNIQUE,
  estudiante_id INTEGER NOT NULL REFERENCES estudiantes(id) ON DELETE CASCADE,
  periodo_id INTEGER NOT NULL REFERENCES periodos_academicos(id) ON DELETE RESTRICT,
  monto REAL NOT NULL CHECK (monto >= 0),
  moneda TEXT NOT NULL DEFAULT 'PEN',
  ambiente TEXT NOT NULL DEFAULT 'SIMULATOR' CHECK (ambiente IN ('SIMULATOR', 'IZIPAY_SANDBOX')),
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE', 'APROBADO', 'RECHAZADO')),
  transaccion_id TEXT,
  comercio_id TEXT,
  firma_verificada INTEGER NOT NULL DEFAULT 0 CHECK (firma_verificada IN (0, 1)),
  raw_status TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Indices para optimizacion de consultas frecuentes
CREATE INDEX IF NOT EXISTS idx_escuelas_facultad ON escuelas(facultad_id);
CREATE INDEX IF NOT EXISTS idx_plan_cursos_plan_serie ON plan_cursos(plan_id, serie);
CREATE INDEX IF NOT EXISTS idx_secciones_periodo_curso ON secciones(periodo_id, curso_id);
CREATE INDEX IF NOT EXISTS idx_secciones_periodo_escuela ON secciones(periodo_id, escuela_id);
CREATE INDEX IF NOT EXISTS idx_horarios_seccion ON horarios(seccion_id);
CREATE INDEX IF NOT EXISTS idx_matriculas_est_per ON matriculas(estudiante_id, periodo_id);
CREATE INDEX IF NOT EXISTS idx_pagos_est_per ON pagos(estudiante_id, periodo_id);
CREATE INDEX IF NOT EXISTS idx_ordenes_pago_est_per ON ordenes_pago(estudiante_id, periodo_id);
CREATE INDEX IF NOT EXISTS idx_kardex_est ON kardex_aprobados(estudiante_id);
CREATE INDEX IF NOT EXISTS idx_auditoria_created ON auditoria(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sesiones_revocadas_exp ON sesiones_revocadas(expires_at);
