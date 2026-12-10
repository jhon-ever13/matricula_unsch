-- Extiende la migración ya aplicada en D1 y conserva matrículas, pagos y cupos.
ALTER TABLE escuelas ADD COLUMN codigo_numerico TEXT
  CHECK (codigo_numerico IS NULL OR codigo_numerico GLOB '[0-9][0-9]');
CREATE UNIQUE INDEX idx_escuelas_codigo_numerico ON escuelas(codigo_numerico);

ALTER TABLE matriculas ADD COLUMN constancia_json TEXT CHECK (constancia_json IS NULL OR json_valid(constancia_json));

CREATE TABLE IF NOT EXISTS prefijos_escuela (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  prefijo TEXT NOT NULL CHECK (length(prefijo) = 2 AND prefijo GLOB '[0-9][0-9]'),
  escuela_id INTEGER NOT NULL REFERENCES escuelas(id) ON DELETE CASCADE,
  programa_id INTEGER REFERENCES programas(id) ON DELETE CASCADE,
  descripcion TEXT NOT NULL,
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  UNIQUE (prefijo, escuela_id, programa_id)
);

-- El código histórico queda disponible para recuperar matrículas. Las nuevas
-- altas y correcciones deben cumplir el formato institucional.
ALTER TABLE estudiantes ADD COLUMN anio_ingreso INTEGER CHECK (anio_ingreso BETWEEN 1990 AND 2099);
ALTER TABLE estudiantes ADD COLUMN periodo_ingreso TEXT;
ALTER TABLE estudiantes ADD COLUMN afiliacion_confirmada INTEGER NOT NULL DEFAULT 1 CHECK (afiliacion_confirmada IN (0, 1));

CREATE TRIGGER validar_codigo_estudiante_nuevo
BEFORE INSERT ON estudiantes
WHEN NEW.codigo_estudiante NOT GLOB '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'
BEGIN
  SELECT RAISE(ABORT, 'CODIGO_ESTUDIANTE_INVALIDO');
END;

CREATE TRIGGER validar_codigo_estudiante_edicion
BEFORE UPDATE OF codigo_estudiante ON estudiantes
WHEN NEW.codigo_estudiante NOT GLOB '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'
BEGIN
  SELECT RAISE(ABORT, 'CODIGO_ESTUDIANTE_INVALIDO');
END;

CREATE TABLE IF NOT EXISTS perfil_academico_periodo (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  estudiante_id INTEGER NOT NULL REFERENCES estudiantes(id) ON DELETE CASCADE,
  periodo_id INTEGER NOT NULL REFERENCES periodos_academicos(id) ON DELETE CASCADE,
  plan_id INTEGER NOT NULL REFERENCES planes_estudio(id) ON DELETE RESTRICT,
  serie INTEGER NOT NULL CHECK (serie IN (100, 200, 300, 400, 500, 600, 700)),
  ciclo INTEGER NOT NULL CHECK (ciclo BETWEEN 1 AND 14),
  condicion_academica TEXT NOT NULL DEFAULT 'REGULAR' CHECK (condicion_academica IN ('REGULAR', 'TERCIO_SUPERIOR', 'OBSERVADO')),
  invicto_acreditado INTEGER NOT NULL DEFAULT 0 CHECK (invicto_acreditado IN (0, 1)),
  creditos_obligatorios INTEGER CHECK (creditos_obligatorios >= 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (estudiante_id, periodo_id)
);

CREATE TABLE kardex_intentos_nuevo (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  estudiante_id INTEGER NOT NULL REFERENCES estudiantes(id) ON DELETE CASCADE,
  curso_id INTEGER NOT NULL REFERENCES cursos(id) ON DELETE RESTRICT,
  periodo_codigo TEXT NOT NULL,
  nota REAL NOT NULL CHECK (nota >= 0 AND nota <= 20),
  estado_acta TEXT NOT NULL DEFAULT 'DEFINITIVO' CHECK (estado_acta IN ('DEFINITIVO', 'PROVISIONAL', 'ANULADO')),
  plan_id INTEGER REFERENCES planes_estudio(id) ON DELETE SET NULL,
  UNIQUE (estudiante_id, curso_id, periodo_codigo)
);

-- La tabla histórica solo admitía aprobaciones definitivas. Se vinculan al
-- plan registrado y se conserva el periodo original de cada acta.
INSERT INTO kardex_intentos_nuevo (id, estudiante_id, curso_id, periodo_codigo, nota, estado_acta, plan_id)
SELECT k.id, k.estudiante_id, k.curso_id, k.periodo_codigo, k.nota, 'DEFINITIVO', e.plan_id
FROM kardex_aprobados k JOIN estudiantes e ON e.id = k.estudiante_id;
DROP TABLE kardex_aprobados;
ALTER TABLE kardex_intentos_nuevo RENAME TO kardex_aprobados;
CREATE INDEX idx_kardex_est ON kardex_aprobados(estudiante_id);

CREATE TABLE IF NOT EXISTS bloques_oferta (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  periodo_id INTEGER NOT NULL REFERENCES periodos_academicos(id) ON DELETE CASCADE,
  escuela_id INTEGER NOT NULL REFERENCES escuelas(id) ON DELETE CASCADE,
  plan_id INTEGER NOT NULL REFERENCES planes_estudio(id) ON DELETE CASCADE,
  serie INTEGER NOT NULL CHECK (serie IN (100, 200, 300, 400, 500, 600, 700)),
  paridad_semestre TEXT NOT NULL CHECK (paridad_semestre IN ('IMPAR', 'PAR')),
  cohorte TEXT NOT NULL DEFAULT 'REGULAR' CHECK (cohorte IN ('REGULAR', 'INGRESANTE')),
  estado TEXT NOT NULL DEFAULT 'PREPARACION' CHECK (estado IN ('PREPARACION', 'PUBLICADO', 'CERRADO')),
  electivos_ids_json TEXT NOT NULL DEFAULT '[]',
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  publicado_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (periodo_id, escuela_id, plan_id, serie, cohorte)
);

CREATE TABLE IF NOT EXISTS ajustes_capacidad (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seccion_id INTEGER NOT NULL REFERENCES secciones(id) ON DELETE CASCADE,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  capacidad_anterior INTEGER NOT NULL CHECK (capacidad_anterior >= 0),
  capacidad_nueva INTEGER NOT NULL CHECK (capacidad_nueva > 0),
  incremento INTEGER NOT NULL,
  motivo TEXT NOT NULL,
  idempotency_key TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_bloques_oferta_scope ON bloques_oferta(periodo_id, escuela_id, plan_id, estado);
CREATE INDEX idx_ajustes_capacidad_sec ON ajustes_capacidad(seccion_id, created_at DESC);
CREATE INDEX idx_prefijos_escuela_prefijo ON prefijos_escuela(prefijo);
