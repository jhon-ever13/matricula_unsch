CREATE TABLE cola_constancias (
  matricula_id INTEGER PRIMARY KEY REFERENCES matriculas(id) ON DELETE CASCADE,
  siguiente_envio INTEGER NOT NULL DEFAULT 0,
  enviado_at TEXT,
  archivado_at TEXT
);

CREATE INDEX idx_cola_constancias_pendientes
ON cola_constancias (siguiente_envio, matricula_id)
WHERE enviado_at IS NULL AND archivado_at IS NULL;
