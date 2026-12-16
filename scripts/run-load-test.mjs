import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startNodeServer } from '../apps/api/src/node-server.ts';
import { resetSqliteDatabase } from './db-reset.mjs';
import config from '../tests/load/concurrencia-k6.json' with { type: 'json' };

const stress = process.argv.includes('--estres');
const { estres, ...normal } = config;
const plan = stress ? { ...normal, ...estres } : normal;
const prefix = stress ? 'k6-estres' : 'k6';
const output = resolve('docs/test-results');
mkdirSync(output, { recursive: true });
const temp = mkdtempSync(resolve(output, 'k6-'));
const dbPath = resolve(temp, 'ensayo.sqlite');
const summary = resolve(output, `${prefix}-summary.json`);
const dashboard = resolve(output, `${prefix}-dashboard.html`);

function readLevels(metrics) {
  const ms = metric => metric.count ? Number(metric['p(95)'].toFixed(2)) : null;
  return plan.porcentajesLectores.map(percent => {
    const lectores = Math.round(plan.poblacionReferencia * percent / 100);
    const metric = name => metrics[`${name}{scenario:lectores_${lectores}}`];
    const errors = metric('errores_lectura');
    const consultas = errors.passes + errors.fails;
    return {
      lectores, consultas, lecturasPorSegundo: consultas / plan.segundosPorNivel,
      portalP95HitMs: ms(metric('portal_hit')), ofertaP95HitMs: ms(metric('oferta_hit')),
      fallos: errors.passes,
    };
  });
}

function verifyDatabase() {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const sections = plan.secciones.map(id => db.prepare(`
      SELECT c.codigo || ' ' || s.codigo_seccion AS seccion,
        s.capacidad_maxima AS capacidad, s.vacantes_ocupadas AS ocupadas,
        s.capacidad_maxima - s.vacantes_ocupadas AS disponibles,
        COUNT(m.id) AS detalles, COUNT(DISTINCT m.estudiante_id) AS alumnos
      FROM secciones s JOIN cursos c ON c.id = s.curso_id
      LEFT JOIN detalle_matricula d ON d.seccion_id = s.id
      LEFT JOIN matriculas m ON m.id = d.matricula_id AND m.estado = 'CONFIRMADA'
      WHERE s.id = ? GROUP BY s.id`).get(id));
    const count = sql => db.prepare(sql).get().n;
    const confirmed = count("SELECT COUNT(*) n FROM matriculas WHERE estado = 'CONFIRMADA'");
    const duplicates = count(`SELECT COUNT(*) n FROM (
      SELECT estudiante_id, periodo_id FROM matriculas GROUP BY estudiante_id, periodo_id HAVING COUNT(*) > 1
    )`);
    const invalid = count('SELECT COUNT(*) n FROM secciones WHERE vacantes_ocupadas NOT BETWEEN 0 AND capacidad_maxima');
    const valid = confirmed === plan.cuposLimitantes && duplicates === 0 && invalid === 0 &&
      sections.every(s => s.ocupadas === confirmed && s.detalles === confirmed && s.alumnos === confirmed);
    return { sections, confirmed, duplicates, invalid, valid };
  } finally {
    db.close();
  }
}

let srv;
try {
  const { counts } = resetSqliteDatabase(dbPath);
  // Las semillas incluyen ocupación histórica sin detalles. Aislar las secciones del ensayo.
  const db = new DatabaseSync(dbPath);
  try {
    // La primera sección limita la selección. Acreditar los requisitos del ciclo VII.
    for (const id of plan.secciones) {
      db.prepare('UPDATE secciones SET vacantes_ocupadas = 0 WHERE id = ?').run(id);
      db.prepare(`INSERT OR IGNORE INTO kardex_aprobados
        (estudiante_id, curso_id, periodo_codigo, nota, estado_acta, plan_id)
        SELECT e.id, p.curso_requisito_id, '2024-II', 15, 'DEFINITIVO', e.plan_id
        FROM estudiantes e JOIN usuarios u ON u.id = e.usuario_id
        JOIN plan_cursos pc ON pc.plan_id = e.plan_id
        JOIN prerrequisitos p ON p.plan_curso_id = pc.id
        JOIN secciones s ON s.curso_id = pc.curso_id
        WHERE u.username LIKE 'est.carga%' AND s.id = ?`).run(id);
    }
    db.prepare('UPDATE secciones SET capacidad_maxima = ? WHERE id = ?').run(plan.cuposLimitantes, plan.secciones[0]);
  } finally {
    db.close();
  }
  process.env.IZIPAY_MODE = 'SIMULATOR';
  srv = startNodeServer({ port: 0, dbPath });
  await once(srv.server, 'listening');
  const port = srv.server.address().port;
  console.log('Datos sintéticos', counts);
  console.log('Resultados de k6 en', output);
  // spawnSync impediría que el servidor Node atendiera las peticiones de k6.
  const child = spawn('k6', [
    'run', '--quiet', '--no-usage-report', '--summary-export', summary, 'tests/load/matricula-k6.js',
  ], {
    stdio: 'inherit',
    env: {
      ...process.env, BASE_URL: `http://127.0.0.1:${port}`, PERFIL_K6: JSON.stringify(plan),
      K6_WEB_DASHBOARD: 'true', K6_WEB_DASHBOARD_PORT: '-1',
      K6_WEB_DASHBOARD_PERIOD: '1s', K6_WEB_DASHBOARD_EXPORT: dashboard,
    },
  });
  const [code] = await once(child, 'close');
  const sql = verifyDatabase();
  if (code !== 0 && code !== 99) throw new Error(`k6 finalizó con código ${code}.`);
  const { metrics } = JSON.parse(readFileSync(summary, 'utf8'));
  const levels = readLevels(metrics);
  console.log('\nLecturas por nivel y latencia p95 con acierto de caché');
  console.table(levels);
  console.log('\nVerificación SQL de concurrencia');
  console.table(sql.sections);
  console.log('Matrículas confirmadas:', sql.confirmed, '| Duplicados:', sql.duplicates, '| Secciones fuera de capacidad:', sql.invalid);
  writeFileSync(resolve(output, `${prefix}-integridad.json`), JSON.stringify({ plan, counts, levels, sql, code }, null, 2));
  if (code !== 0 || !sql.valid || levels.some(l => l.portalP95HitMs === null || l.ofertaP95HitMs === null)) {
    throw new Error(`Revisar muestras, umbrales e integridad (k6: ${code}, SQL: ${sql.valid}).`);
  }
  console.log('Reporte HTML:', dashboard);
} finally {
  if (srv) await srv.close();
  rmSync(temp, { recursive: true, force: true });
}
