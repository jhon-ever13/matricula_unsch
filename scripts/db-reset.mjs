import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

const DROP_TABLES_SQL = `
PRAGMA foreign_keys = OFF;
DROP TABLE IF EXISTS auditoria;
DROP TABLE IF EXISTS detalle_matricula;
DROP TABLE IF EXISTS matriculas;
DROP TABLE IF EXISTS pagos;
DROP TABLE IF EXISTS horarios;
DROP TABLE IF EXISTS secciones;
DROP TABLE IF EXISTS kardex_aprobados;
DROP TABLE IF EXISTS estudiantes;
DROP TABLE IF EXISTS usuarios;
DROP TABLE IF EXISTS periodos_academicos;
DROP TABLE IF EXISTS prerrequisitos;
DROP TABLE IF EXISTS plan_cursos;
DROP TABLE IF EXISTS cursos;
DROP TABLE IF EXISTS planes_estudio;
DROP TABLE IF EXISTS programas;
DROP TABLE IF EXISTS escuelas;
DROP TABLE IF EXISTS facultades;
PRAGMA foreign_keys = ON;
`;

export function resetSqliteDatabase(targetPath = process.env.DATABASE_PATH || resolve(rootDir, 'database/local.sqlite')) {
  const dbPath = resolve(rootDir, targetPath);
  mkdirSync(dirname(dbPath), { recursive: true });

  let lockedByOtherProcess = false;
  for (const suffix of ['', '-shm', '-wal']) {
    const file = `${dbPath}${suffix}`;
    if (existsSync(file)) {
      try {
        rmSync(file, { force: true });
      } catch (err) {
        const code = err && typeof err === 'object' ? err.code : '';
        if (code === 'EPERM' || code === 'EBUSY') {
          lockedByOtherProcess = true;
        } else {
          throw err;
        }
      }
    }
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  if (lockedByOtherProcess) {
    db.exec(DROP_TABLES_SQL);
  }
  db.exec('PRAGMA foreign_keys = ON;');

  const migrationSql = readFileSync(resolve(rootDir, 'database/migrations/0001_initial_schema.sql'), 'utf8');
  const seedBaseSql = readFileSync(resolve(rootDir, 'database/seed/0001_seed_unsch.sql'), 'utf8');
  const seedStructureSql = readFileSync(resolve(rootDir, 'database/seed/0002_seed_estructura_unsch.sql'), 'utf8');

  db.exec(migrationSql);
  db.exec(seedBaseSql);
  db.exec(seedStructureSql);

  const counts = {
    facultades: db.prepare('SELECT COUNT(*) AS c FROM facultades').get().c,
    escuelas: db.prepare('SELECT COUNT(*) AS c FROM escuelas').get().c,
    programas: db.prepare('SELECT COUNT(*) AS c FROM programas').get().c,
    planes: db.prepare('SELECT COUNT(*) AS c FROM planes_estudio').get().c,
    cursos: db.prepare('SELECT COUNT(*) AS c FROM cursos').get().c,
    planCursos: db.prepare('SELECT COUNT(*) AS c FROM plan_cursos').get().c,
    secciones: db.prepare('SELECT COUNT(*) AS c FROM secciones').get().c,
    usuarios: db.prepare('SELECT COUNT(*) AS c FROM usuarios').get().c,
    estudiantes: db.prepare('SELECT COUNT(*) AS c FROM estudiantes').get().c,
  };

  db.close();
  return { dbPath, counts, lockedByOtherProcess };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  const result = resetSqliteDatabase(target);
  console.log('Base SQLite local inicializada:', result.dbPath);
  console.log('Conteos iniciales:', JSON.stringify(result.counts));
}
