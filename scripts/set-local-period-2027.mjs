import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

// Exclusivo para SQLite local. No ejecuta Wrangler ni modifica D1.
mkdirSync('.wrangler/local-backups', { recursive: true });
for (const name of ['local', 'demo-local']) {
  const path = resolve('database', name + '.sqlite');
  if (!existsSync(path)) continue;
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000');
  try {
    if (db.prepare("SELECT id FROM periodos_academicos WHERE codigo = '2027-I'").get()) {
      console.log(name, 'ya contiene 2027-I');
      continue;
    }
    const source = db.prepare("SELECT id FROM periodos_academicos WHERE estado = 'ACTIVO' ORDER BY id DESC LIMIT 1").get();
    if (!source) throw new Error('No existe un periodo local para copiar.');
    const backup = resolve('.wrangler/local-backups', name + '-' + Date.now() + '.sqlite');
    db.prepare('VACUUM INTO ?').run(backup);
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare("UPDATE periodos_academicos SET estado = 'CERRADO' WHERE estado = 'ACTIVO'").run();
      const target = Number(db.prepare(
        "INSERT INTO periodos_academicos (codigo,nombre,fecha_inicio,fecha_fin,estado,fase) VALUES ('2027-I','Semestre Académico 2027-I','2027-03-15','2027-07-16','ACTIVO','Fase Regular')",
      ).run().lastInsertRowid);
      // Copiar la configuración de demostración, sin trasladar matrículas, pagos ni borradores.
      for (const table of ['perfil_academico_periodo', 'politicas_academicas', 'bloques_oferta', 'ventanas_matricula']) {
        const columns = db.prepare('PRAGMA table_info(' + table + ')').all()
          .map(c => c.name).filter(c => c !== 'id');
        const expressions = columns.map(c => c === 'periodo_id' ? String(target)
          : table === 'ventanas_matricula' && c === 'inicio_iso' ? "'2026-12-15T00:00:00-05:00'"
          : table === 'ventanas_matricula' && c === 'cierre_iso' ? "'2027-07-16T23:59:59-05:00'"
          : c);
        db.prepare('INSERT INTO ' + table + ' (' + columns.join(',') + ') SELECT ' +
          expressions.join(',') + ' FROM ' + table + ' WHERE periodo_id = ?').run(source.id);
      }
      const sectionColumns = db.prepare('PRAGMA table_info(secciones)').all().map(c => c.name).filter(c => c !== 'id');
      const schedules = db.prepare('PRAGMA table_info(horarios)').all().map(c => c.name).filter(c => c !== 'id');
      for (const section of db.prepare('SELECT id FROM secciones WHERE periodo_id = ?').all(source.id)) {
        const next = db.prepare('INSERT INTO secciones (' + sectionColumns.join(',') + ') SELECT ' +
          sectionColumns.map(c => c === 'periodo_id' ? String(target) : c === 'vacantes_ocupadas' ? '0' : c).join(',') +
          ' FROM secciones WHERE id = ?').run(section.id).lastInsertRowid;
        db.prepare('INSERT INTO horarios (' + schedules.join(',') + ') SELECT ' +
          schedules.map(c => c === 'seccion_id' ? String(next) : c).join(',') +
          ' FROM horarios WHERE seccion_id = ?').run(section.id);
      }
      if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('Error de integridad.');
      db.exec('COMMIT');
      console.log(name, 'periodo activo 2027-I creado con oferta local y vacantes nuevas');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  } finally {
    db.close();
  }
}
