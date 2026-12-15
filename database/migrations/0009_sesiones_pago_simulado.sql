CREATE TABLE sesiones_pago_simulado (
  id TEXT PRIMARY KEY,
  estudiante_id INTEGER NOT NULL REFERENCES estudiantes(id),
  periodo_id INTEGER NOT NULL REFERENCES periodos_academicos(id),
  metodo TEXT NOT NULL CHECK (metodo IN ('YAPE', 'TARJETA')),
  monto REAL NOT NULL,
  codigo TEXT NOT NULL,
  vence INTEGER NOT NULL,
  intentos INTEGER NOT NULL DEFAULT 0,
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE','APROBADO','RECHAZADO','CANCELADO'))
);
CREATE INDEX sesiones_simuladas_titular ON sesiones_pago_simulado(estudiante_id,periodo_id);
