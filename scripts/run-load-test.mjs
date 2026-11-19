import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startNodeServer } from '../apps/api/src/node-server.ts';
import { resetSqliteDatabase } from './db-reset.mjs';

const LOAD_DB_PATH = resolve(process.cwd(), 'database/load-test.sqlite');
const SUMMARY_PATH = resolve(process.cwd(), 'docs/test-results/k6-summary.json');
const PORT = 8788;

mkdirSync(resolve(process.cwd(), 'docs/test-results'), { recursive: true });
resetSqliteDatabase(LOAD_DB_PATH);

const srv = startNodeServer({ port: PORT, dbPath: LOAD_DB_PATH });

try {
  const k6Res = spawnSync(
    'k6',
    ['run', 'tests/load/matricula-k6.js', `--summary-export=${SUMMARY_PATH}`],
    {
      stdio: 'inherit',
      env: { ...process.env, BASE_URL: `http://127.0.0.1:${PORT}` },
    },
  );

  if (k6Res.status !== 0) {
    throw new Error(`k6 terminó con código ${k6Res.status}`);
  }

  const db = new DatabaseSync(LOAD_DB_PATH);
  const sec = db.prepare('SELECT capacidad_maxima, vacantes_ocupadas FROM secciones WHERE id = 12').get();
  const det = db.prepare('SELECT COUNT(*) AS c FROM detalle_matricula WHERE seccion_id = 12').get();
  const dup = db
    .prepare(
      'SELECT COUNT(*) AS c FROM (SELECT estudiante_id FROM matriculas GROUP BY estudiante_id, periodo_id HAVING COUNT(*) > 1)',
    )
    .get();
  db.close();

  console.log('\nVerificacion SQL Post-Carga (IS-408 K):', {
    capacidadMaxima: sec.capacidad_maxima,
    vacantesOcupadas: sec.vacantes_ocupadas,
    detallesConfirmados: det.c,
    matriculasDuplicadas: dup.c,
  });

  if (sec.vacantes_ocupadas !== 5 || det.c !== 5 || dup.c !== 0) {
    throw new Error('Fallo de invariante de concurrencia en prueba de carga k6.');
  }
} finally {
  await srv.close();
  for (const suffix of ['', '-shm', '-wal']) {
    const file = `${LOAD_DB_PATH}${suffix}`;
    if (existsSync(file)) rmSync(file, { force: true });
  }
}
