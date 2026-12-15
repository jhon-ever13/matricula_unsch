import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { getStudentTurnInfo } from '../../apps/api/src/modules/enrollment/enrollment.service.ts';
import { D1SqliteAdapter } from '../../apps/api/src/db/d1-sqlite-adapter.ts';
import type { Env, ReceiptArchiveMessage } from '../../apps/api/src/db/d1-types.ts';
import { computeHmacSha256Hex } from '../../apps/api/src/modules/auth/crypto.ts';
import { createWorkerHandler } from '../../apps/api/src/worker.ts';
import { migrateSqliteDatabase, resetSqliteDatabase } from '../../scripts/db-reset.mjs';

const TEST_IZIPAY_HASH_KEY = 'clave-sintetica-solo-para-pruebas';
const TEST_DB_PATH = resolve(process.cwd(), 'database/test-integration.sqlite');

test('PDF de matrícula privado por alumno y etapa, sin consumir cupos por descarga', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const token = await loginAs('27220452');
    const other = await loginAs('27220890');
    const admin = await loginAs('admin.oti');
    const preview = '/api/enrollments/proforma.pdf';
    const sheet = '/api/enrollments/ficha.pdf';
    const body = { seccionIds: [2, 4] };
    const seats = () => adapter.prepare('SELECT SUM(vacantes_ocupadas) AS n FROM secciones').first();
    const before = await seats();
    assert.equal((await apiRequest(sheet)).status, 401);
    assert.equal((await apiRequest(sheet, { token: admin })).status, 403);
    assert.equal((await apiRequest(preview, { method: 'POST', token, body: { seccionIds: [] } })).status, 400);
    assert.equal((await apiRequest(preview, { method: 'POST', token, body: { seccionIds: [999999] } })).status, 409);
    const draft = await apiRequest(preview, { method: 'POST', token, body });
    assert.equal(draft.headers.get('Content-Type'), 'application/pdf');
    assert.equal(draft.headers.get('Cache-Control'), 'private, no-store');
    assert.deepEqual(await seats(), before);
    assert.equal((await apiRequest(sheet, { token })).status, 404);
    const confirmed = await apiRequest('/api/enrollments/confirm', {
      method: 'POST', token, body: { ...body, idempotencyKey: 'pdf-matricula-confirmada' },
    });
    assert.equal(confirmed.status, 201);
    const after = await seats();
    assert.equal((await apiRequest(preview, { method: 'POST', token, body })).status, 409);
    assert.equal((await apiRequest(sheet + '?estudianteId=1', { token: other })).status, 404);
    for (let i = 0; i < 2; i++) {
      const file = await apiRequest(sheet, { token });
      assert.equal(file.headers.get('Content-Type'), 'application/pdf');
      assert.equal(file.headers.get('Cache-Control'), 'private, no-store');
    }
    assert.deepEqual(await seats(), after);
  } finally {
    cleanup();
  }
});

test('Esquela UNSCH según borrador y acta definitiva, sin aceptar montos del navegador', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const token = await loginAs('27220452');
    const payment = async () => (await apiRequest('/api/payments/my-status', { token })).json.payment;
    await adapter.exec(`
      UPDATE pagos SET estado = 'PENDIENTE' WHERE estudiante_id = 1;
      INSERT INTO kardex_aprobados (estudiante_id, curso_id, periodo_codigo, nota, estado_acta, plan_id)
      SELECT 1, curso_id, '2024-II', 9, CASE WHEN id = 4 THEN 'DEFINITIVO' ELSE 'PROVISIONAL' END, 1
      FROM secciones WHERE id IN (2,4);
    `);
    assert.equal((await payment()).monto, 47);
    const draft = await apiRequest('/api/enrollments/draft', {
      method: 'PUT', token, body: { seccionIds: [2, 4], expectedVersion: 0, monto: 1 },
    });
    assert.equal(draft.status, 200);
    assert.equal((await payment()).monto, 72);
    await adapter.exec('UPDATE perfil_academico_periodo SET carne_autorizado=1 WHERE estudiante_id=1 AND periodo_id=2');
    assert.equal((await payment()).monto, 89.7);
    const simulated = await apiRequest('/api/payments/simulate', {
      method: 'POST', token, body: { estado: 'APROBADO', monto: 0.01 },
    });
    assert.equal(simulated.json.payment.monto, 89.7);
    const confirm = (seccionIds: number[]) => apiRequest('/api/enrollments/confirm', {
      method: 'POST', token, body: { seccionIds, idempotencyKey: 'esquela-seleccion-' + seccionIds.join('-') },
    });
    assert.equal((await confirm([2])).status, 409);
    const ok = await confirm([2, 4]);
    assert.equal(ok.status, 201);
    assert.equal(ok.json.receipt.items.find((item: { seccionId: number }) => item.seccionId === 4).vezMatricula, 2);
  } finally {
    cleanup();
  }
});

test('Esquela de primera matrícula y recargo extemporáneo de primera profesión', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const token = await loginAs('27220890');
    await adapter.exec(`
      UPDATE estudiantes SET periodo_ingreso = '2025-1' WHERE id = 3;
      UPDATE perfil_academico_periodo SET ciclo = 1, serie = 100 WHERE estudiante_id = 3 AND periodo_id = 2;
      UPDATE periodos_academicos SET fase = 'Matrícula extemporánea' WHERE id = 2;
    `);
    const res = await apiRequest('/api/payments/my-status', { token });
    assert.equal(res.json.payment.monto, 97);
  } finally {
    cleanup();
  }
});

test('OTI desactiva y reactiva un turno sin cambiar fechas ni afectar matrículas confirmadas', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const admin = await loginAs('admin.oti');
    const student = await loginAs('27220452');
    const windows = async () => (await apiRequest('/api/admin/windows?periodoId=2', { token: admin })).json.windows;
    const initial = await windows();
    const regular = initial.find((w: { condicionAcademica: string }) => w.condicionAcademica === 'REGULAR');
    const path = `/api/admin/windows/${regular.id}/enabled`;
    const toggle = (enabled: unknown, token = admin) =>
      apiRequest(path, { method: 'PUT', token, body: { habilitadaOti: enabled } });
    assert.equal((await apiRequest(path, { method: 'PUT', body: { habilitadaOti: false } })).status, 401);
    assert.equal((await toggle(false, student)).status, 403);
    assert.equal((await toggle('false')).status, 400);
    assert.equal((await toggle(false)).status, 200);
    const disabled = (await windows()).find((w: { id: number }) => w.id === regular.id);
    assert.equal(disabled.estado, 'DESHABILITADO');
    assert.equal(disabled.inicioIso, regular.inicioIso);
    assert.equal(disabled.cierreIso, regular.cierreIso);
    await apiRequest('/api/public/portal');
    assert.deepEqual((await apiRequest('/api/offerings', { token: student })).json.data.sections, []);
    const confirm = () => apiRequest('/api/enrollments/confirm', {
      method: 'POST', token: student, body: { seccionIds: [2,4], idempotencyKey: 'turno-activar-desactivar' },
    });
    assert.notEqual((await confirm()).status, 201);
    assert.equal((await toggle(true)).status, 200);
    assert.equal((await confirm()).status, 201);
    assert.equal((await toggle(false)).status, 200);
    assert.equal((await apiRequest('/api/enrollments/my-receipt', { token: student })).status, 200);
    const others = (await windows()).filter((w: { id: number }) => w.id !== regular.id);
    assert.deepEqual(others, initial.filter((w: { id: number }) => w.id !== regular.id));
    const logs = await adapter.prepare("SELECT COUNT(*) AS n FROM auditoria WHERE accion IN ('ACTIVAR_TURNO','DESACTIVAR_TURNO')").first<{ n: number }>();
    assert.equal(logs?.n, 3);
    await adapter.prepare("UPDATE ventanas_matricula SET cierre_iso='2020-01-01T10:00:00-05:00' WHERE id=?").bind(regular.id).run();
    assert.equal((await toggle(true)).json.code, 'TURNO_VENCIDO');
  } finally { cleanup(); }
});

test('Checkout simulado valida titular, importe, caducidad, intentos, cancelación y datos sintéticos', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const token = await loginAs('27220890');
    const other = await loginAs('27220452');
    const admin = await loginAs('admin.oti');
    const path = '/api/payments/simulator/checkout';
    const send = (body: unknown, auth = token) => apiRequest(path, { method: 'POST', token: auth, body });
    const start = async (method = 'YAPE') => {
      const res = await send({ action: 'start', method, amount: 0.01 });
      assert.equal(res.status, 200);
      assert.equal(res.json.session.amount, 47);
      return res.json.session;
    };
    assert.equal((await apiRequest(path, { method: 'POST', body: {} })).status, 401);
    assert.equal((await send({ action: 'start', method: 'YAPE' }, admin)).status, 403);
    let session = await start();
    const confirm = (s: any, fields: object, auth = token) => send({ action: 'confirm', sessionId: s.id, ...fields }, auth);
    assert.equal((await confirm(session, { phone: '900000001', code: session.code }, other)).status, 404);
    assert.equal((await confirm(session, { phone: '987654321', code: session.code })).status, 400);
    for (let i=0; i<3; i++) assert.equal((await confirm(session, { phone:'900000001', code:'000000' })).status, 422);
    assert.equal((await confirm(session, { phone:'900000001', code:session.code })).status, 409);
    session = await start();
    await adapter.prepare('UPDATE sesiones_pago_simulado SET vence=0 WHERE id=?').bind(session.id).run();
    assert.equal((await confirm(session, { phone:'900000001', code:session.code })).status, 409);
    session = await start();
    assert.equal((await send({ action:'cancel', sessionId:session.id })).json.estado, 'CANCELADO');
    assert.equal((await confirm(session, { phone:'900000001', code:session.code })).status, 409);
    session = await start();
    const bad = await confirm(session, { phone:'900000002', code:session.code });
    assert.equal(bad.json.estado, 'RECHAZADO');
    session = await start('TARJETA');
    await adapter.prepare('UPDATE perfil_academico_periodo SET carne_autorizado=1 WHERE estudiante_id=3 AND periodo_id=2').run();
    assert.equal((await confirm(session, { card:'4111111111111111', holder:'ALUMNO PRUEBA', expiry:'12/30', cvv:'123' })).status, 409);
    await adapter.prepare('UPDATE perfil_academico_periodo SET carne_autorizado=0 WHERE estudiante_id=3 AND periodo_id=2').run();
    session = await start('TARJETA');
    assert.equal((await confirm(session, { card:'1234567890123456', holder:'ALUMNO PRUEBA', expiry:'12/30', cvv:'123' })).status, 400);
    const ok = await confirm(session, { card:'4111 1111 1111 1111', holder:'ALUMNO PRUEBA', expiry:'12/30', cvv:'123' });
    assert.equal(ok.json.estado, 'APROBADO');
    assert.equal((await confirm(session, { card:'4111111111111111', holder:'ALUMNO PRUEBA', expiry:'12/30', cvv:'123' })).status, 409);
    const payment = (await apiRequest('/api/payments/my-status', { token })).json.payment;
    assert.equal(payment.monto,47);
    assert.equal(payment.pasarela,'SIMULADOR_TARJETA');
    const audit = await adapter.prepare("SELECT detalle_json FROM auditoria WHERE accion='CHECKOUT_SIMULADO'").all<{detalle_json:string}>();
    assert.equal(audit.results.length,2);
    assert.ok(audit.results.every(r=>!r.detalle_json.includes('4111')&&!r.detalle_json.includes('cvv')&&!r.detalle_json.includes('900000')));
  } finally { cleanup(); }
});

function setupTestContext(options: {
  even?: boolean;
  paymentMode?: string;
  getEdgeCache?: Parameters<typeof createWorkerHandler>[0];
  bindings?: Pick<Env, 'RECEIPT_QUEUE' | 'RECEIPT_ARCHIVE' | 'IZIPAY_MERCHANT_CODE' | 'IZIPAY_API_KEY' | 'IZIPAY_PUBLIC_KEY'>;
} = {}) {
  resetSqliteDatabase(TEST_DB_PATH);
  const adapter = new D1SqliteAdapter(TEST_DB_PATH);
  if (options.even) {
    void adapter.exec(`
      UPDATE periodos_academicos SET codigo = '2026-2' WHERE id = 2;
      UPDATE bloques_oferta SET paridad_semestre = 'PAR', electivos_ids_json = '[]' WHERE periodo_id = 2;
      UPDATE perfil_academico_periodo SET ciclo = 8 WHERE periodo_id = 2 AND serie = 400;
    `);
  }
  const worker = createWorkerHandler(options.getEdgeCache);
  const env: Env = {
    DB: adapter,
    JWT_SECRET: 'test-jwt-secret-unsch-2025',
    IZIPAY_MODE: options.paymentMode ?? 'SIMULATOR',
    IZIPAY_HASH_KEY: TEST_IZIPAY_HASH_KEY,
    ...options.bindings,
  };

  async function apiRequest(
    path: string,
    options: {
      method?: string;
      token?: string;
      body?: unknown;
      headers?: Record<string, string>;
      defer?: (work: Promise<unknown>) => void;
      https?: boolean;
    } = {},
  ) {
    const headers = new Headers(options.headers);
    if (options.body !== undefined) {
      headers.set('Content-Type', 'application/json');
    }
    if (options.token) {
      headers.set('Authorization', `Bearer ${options.token}`);
    }
    const req = new Request(`${options.https ? 'https' : 'http'}://localhost${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const res = await worker.fetch(req, env, options.defer ? { waitUntil: options.defer } : undefined);
    const json = (await res.json().catch(() => ({}))) as Record<string, any>;
    return { status: res.status, headers: res.headers, json };
  }

  async function loginAs(identifier: string): Promise<string> {
    const res = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { identifier, password: 'Unsch2025!' },
    });
    assert.equal(res.status, 200, `Fallo login de ${identifier}`);
    return res.json.token as string;
  }

  function cleanup() {
    adapter.close();
    for (const suffix of ['', '-shm', '-wal']) {
      const f = `${TEST_DB_PATH}${suffix}`;
      if (existsSync(f)) rmSync(f, { force: true });
    }
  }

  return { adapter, apiRequest, loginAs, cleanup, worker, env };
}

test('la migración de una base existente conserva actas, matrículas y ocupación', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(readFileSync(new URL('../../database/migrations/0001_initial_schema.sql', import.meta.url), 'utf8'));
    db.exec(`
      INSERT INTO facultades (id, codigo, nombre) VALUES (1, 'F', 'Facultad');
      INSERT INTO escuelas (id, facultad_id, codigo, nombre) VALUES (1, 1, 'EPIS', 'Sistemas');
      INSERT INTO programas (id, escuela_id, codigo, nombre, grado) VALUES (1, 1, 'EPIS', 'Sistemas', 'Grado');
      INSERT INTO planes_estudio (id, programa_id, codigo, anio) VALUES (1, 1, '2018-R', 2018);
      INSERT INTO periodos_academicos (id, codigo, nombre, fecha_inicio, fecha_fin, estado)
        VALUES (1, '2025-I', 'Periodo de prueba', '2025-01-01', '2025-06-01', 'ACTIVO');
      INSERT INTO cursos (id, codigo, nombre) VALUES
        (1, 'IS-401', 'Arquitectura de Software'), (2, 'IS-488', 'Arquitectura de software');
      UPDATE programas SET codigo = 'P-EPIS' WHERE id = 1;
      INSERT INTO plan_cursos (id, plan_id, curso_id, ciclo, serie, paridad_semestre, creditos)
        VALUES (1, 1, 1, 7, 400, 'IMPAR', 4), (2, 1, 2, 8, 400, 'PAR', 4);
      INSERT INTO usuarios (id, username, email, password_hash, rol, nombre_completo)
        VALUES (1, 'titular', 'titular@example.test', 'fixture', 'ESTUDIANTE', 'Estudiante');
      INSERT INTO estudiantes (id, usuario_id, codigo_estudiante, dni, programa_id, plan_id)
        VALUES (1, 1, '202000001', '00000001', 1, 1);
      INSERT INTO kardex_aprobados (estudiante_id, curso_id, periodo_codigo, nota)
        VALUES (1, 1, '2024-I', 16);
      INSERT INTO secciones (id, curso_id, periodo_id, escuela_id, codigo_seccion, docente, aula, capacidad_maxima, vacantes_ocupadas)
        VALUES (1, 1, 1, 1, 'A', 'Docente', 'Aula', 2, 1);
      INSERT INTO matriculas (id, codigo_verificacion, estudiante_id, periodo_id, total_creditos, idempotency_key)
        VALUES (1, 'MAT-ANTERIOR', 1, 1, 4, 'clave-anterior');
      INSERT INTO detalle_matricula (matricula_id, seccion_id, creditos) VALUES (1, 1, 4);
    `);
    migrateSqliteDatabase(db, true);
    migrateSqliteDatabase(db, true);
    assert.equal(db.prepare('SELECT codigo_verificacion FROM matriculas').get()?.codigo_verificacion, 'MAT-ANTERIOR');
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM detalle_matricula').get()?.total, 1);
    assert.equal(db.prepare('SELECT vacantes_ocupadas FROM secciones').get()?.vacantes_ocupadas, 1);
    assert.equal(db.prepare('SELECT activa FROM secciones').get()?.activa, 0);
    assert.deepEqual(db.prepare('SELECT curso_id FROM plan_cursos').all().map(({ curso_id }) => curso_id), [2]);
    assert.equal(db.prepare("SELECT activo FROM cursos WHERE codigo = 'IS-401'").get()?.activo, 0);
    assert.equal(db.prepare('SELECT estado_acta FROM kardex_aprobados').get()?.estado_acta, 'DEFINITIVO');
    assert.equal(db.prepare('SELECT plan_id FROM kardex_aprobados').get()?.plan_id, 1);
    assert.equal(db.prepare('SELECT curso_id FROM kardex_aprobados').get()?.curso_id, 1);
    assert.equal(db.prepare('SELECT max_electivos_por_periodo FROM planes_estudio').get()?.max_electivos_por_periodo, 1);
    assert.equal(db.prepare('SELECT codigo_estudiante FROM estudiantes').get()?.codigo_estudiante, '202000001');
    assert.throws(() => db.exec("UPDATE estudiantes SET codigo_estudiante = '1234567'"), /CODIGO_ESTUDIANTE_INVALIDO/);
    db.exec("UPDATE estudiantes SET codigo_estudiante = '27200001'");
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    db.close();
  }
});

test('Integración: los créditos previos se cuentan una vez por curso y bloquean la matrícula sin consumir cupos', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    await adapter.exec(`
      INSERT INTO kardex_aprobados (estudiante_id, curso_id, periodo_codigo, nota, estado_acta, plan_id)
      SELECT 1, id, '2023-I', 15, 'DEFINITIVO', 1 FROM cursos WHERE codigo = 'IS-382';

      INSERT INTO kardex_aprobados (estudiante_id, curso_id, periodo_codigo, nota, estado_acta, plan_id)
      SELECT 1, id, '2025-I', 16, 'DEFINITIVO', 1 FROM cursos WHERE codigo = 'IS-481';
    `);
    const token = await loginAs('27220452');
    const me = await apiRequest('/api/auth/me', { token });
    assert.equal(me.json.profile.creditosAprobados, 12);
    assert.equal(me.json.profile.maxElectivosPorPeriodo, 1);

    const offer = await apiRequest('/api/academic/eligible-courses', { token });
    assert.equal(offer.status, 200);
    assert.ok(!offer.json.data.sections.some((section: { id: number }) => section.id === 10));
    const blocked = offer.json.data.ineligibleSections.find((section: { id: number }) => section.id === 10);
    assert.deepEqual(blocked?.requisitoCreditos, { minimo: 85, aprobados: 12 });
    assert.match(blocked?.motivoBloqueo, /85 créditos aprobados.*12/);

    const publicOffer = await apiRequest('/api/public/schedules?planId=1');
    assert.equal(publicOffer.status, 200);
    const publicCourse = publicOffer.json.data.courses.find((course: { codigo: string }) => course.codigo === 'IS-487');
    assert.deepEqual(publicCourse?.requisitoCreditos, { minimo: 85, aprobados: null });

    const occupancy = () => adapter.prepare('SELECT vacantes_ocupadas FROM secciones WHERE id = 10').first<number>('vacantes_ocupadas');
    const before = await occupancy();
    for (const action of ['validate', 'confirm']) {
      const res = await apiRequest(`/api/enrollments/${action}`, {
        method: 'POST',
        token,
        body: { seccionIds: [10], ...(action === 'confirm' && { idempotencyKey: 'key-creditos-previos-001' }) },
      });
      assert.equal(res.status, 422);
      assert.equal(res.json.code, 'CREDITOS_PREVIOS_INSUFICIENTES');
    }
    assert.equal(await occupancy(), before);
  } finally {
    cleanup();
  }
});

test('Integración: el mínimo exacto de créditos habilita los electivos y el plan permite confirmar uno por semestre', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext({ even: true });
  try {
    await adapter.exec(`
      INSERT INTO kardex_aprobados (estudiante_id, curso_id, periodo_codigo, nota, estado_acta, plan_id)
      SELECT 1, curso_id, '2025-II', 15, 'DEFINITIVO', 1
      FROM plan_cursos WHERE plan_id = 1 AND ciclo <= 6;

      INSERT INTO secciones (id, curso_id, periodo_id, escuela_id, codigo_seccion, docente, aula, capacidad_maxima)
      SELECT CASE codigo WHEN 'IS-882' THEN 9001 ELSE 9002 END, id, 2, 1, 'A', 'Docente', 'Aula', 10
      FROM cursos WHERE codigo IN ('IS-882', 'IS-884');

      UPDATE bloques_oferta SET electivos_ids_json = (
        SELECT json_group_array(id) FROM cursos WHERE codigo IN ('IS-882', 'IS-884')
      )
      WHERE periodo_id = 2 AND plan_id = 1 AND serie = 400 AND cohorte = 'REGULAR';
    `);
    const token = await loginAs('27220452');
    const offer = await apiRequest('/api/academic/eligible-courses', { token });
    assert.equal(offer.status, 200);
    assert.equal(offer.json.data.creditosAprobados, 126);
    for (const id of [9001, 9002]) {
      const section = offer.json.data.sections.find((item: { id: number }) => item.id === id);
      assert.deepEqual(section?.requisitoCreditos, { minimo: 126, aprobados: 126 });
    }
    const secondElective = offer.json.data.sections.find((section: { id: number }) => section.id === 9002);
    const alternatives = await apiRequest(`/api/offerings/alternatives?cursoId=${secondElective.cursoId}&selectedSeccionIds=9001`, { token });
    assert.equal(alternatives.status, 200);
    assert.deepEqual(alternatives.json.data.alternatives, []);

    const selections = { seccionIds: [9001, 9002] };
    const validation = await apiRequest('/api/enrollments/validate', { method: 'POST', token, body: selections });
    assert.equal(validation.status, 422);
    assert.equal(validation.json.code, 'LIMITE_ELECTIVOS');
    const rejected = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token,
      body: { ...selections, idempotencyKey: 'key-limite-electivos-001' },
    });
    assert.equal(rejected.status, 422);
    assert.equal(rejected.json.code, 'LIMITE_ELECTIVOS');
    const occupancy = await adapter
      .prepare('SELECT SUM(vacantes_ocupadas) AS total FROM secciones WHERE id IN (9001, 9002)')
      .first<number>('total');
    assert.equal(occupancy, 0);

    const confirmed = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token,
      body: { seccionIds: [9001], idempotencyKey: 'key-limite-electivos-002' },
    });
    assert.equal(confirmed.status, 201);
    assert.equal(confirmed.json.receipt.totalCreditos, 3);
  } finally {
    cleanup();
  }
});

test('Integracion: cache selectiva HIT/MISS, invalidacion administrativa y proteccion no-store', async () => {
  const { apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const first = await apiRequest('/api/catalog/public-offerings?planId=1');
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('X-Cache-Status'), 'MISS');

    const second = await apiRequest('/api/catalog/public-offerings?planId=1');
    assert.equal(second.status, 200);
    assert.equal(second.headers.get('X-Cache-Status'), 'HIT');

    const studentToken = await loginAs('27220452');
    const privateRes = await apiRequest('/api/offerings', { token: studentToken });
    assert.equal(privateRes.status, 200);
    assert.equal(privateRes.headers.get('Cache-Control'), 'private, no-store');

    const adminToken = await loginAs('admin.oti');
    const patchRes = await apiRequest('/api/admin/sections/3/expand', {
      method: 'POST',
      token: adminToken,
      body: { incremento: 5, expectedCapacidad: 20, motivo: 'Prueba de invalidación de caché' },
    });
    assert.equal(patchRes.status, 200);

    const afterMutation = await apiRequest('/api/catalog/public-offerings?planId=1');
    assert.equal(afterMutation.status, 200);
    assert.equal(afterMutation.headers.get('X-Cache-Status'), 'MISS');
  } finally {
    cleanup();
  }
});

test('el caché público comparte alias, conserva su caducidad y omite sesiones autenticadas', async () => {
  const edge = new Map<string, Response>();
  let failEdge = false;
  const { apiRequest, loginAs, cleanup } = setupTestContext({
    getEdgeCache: () => ({
      async match(request) {
        if (failEdge) throw new Error('Cache no disponible');
        return edge.get((request as Request).url)?.clone();
      },
      async put(request, response) {
        if (failEdge) throw new Error('Cache no disponible');
        edge.set((request as Request).url, response.clone());
      },
    }),
  });
  try {
    const first = await apiRequest('/api/public/schedules?planId=01&unused=value', {
      headers: { 'X-Request-Id': 'trace-first' },
    });
    assert.equal(first.headers.get('X-Cache-Status'), 'MISS');
    assert.equal(edge.size, 1);
    const second = await apiRequest('/api/catalog/public-offerings?planId=1', {
      headers: { 'X-Request-Id': 'trace-second' },
    });
    assert.equal(second.headers.get('X-Cache-Layer'), 'EDGE');
    assert.equal(second.headers.get('X-Request-Id'), 'trace-second');
    assert.equal(second.headers.get('X-Unsch-Cache-At'), null);
    assert.deepEqual(first.json, second.json);

    const cookie = await apiRequest('/api/public/schedules', { headers: { Cookie: 'unsch_session=test' } });
    assert.equal(cookie.headers.get('X-Cache-Status'), 'BYPASS');
    assert.equal(cookie.headers.get('Cache-Control'), 'private, no-store');
    const token = await loginAs('27220452');
    const privateOffer = await apiRequest('/api/offerings', { token });
    assert.equal(privateOffer.headers.get('Cache-Control'), 'private, no-store');
    assert.equal(edge.size, 1);

    const [key, response] = [...edge.entries()][0]!;
    const headers = new Headers(response.headers);
    headers.set('X-Unsch-Cache-At', String(Date.now() - 31_000));
    edge.set(key, new Response(response.body, { status: 200, headers }));
    const expired = await apiRequest('/api/public/schedules');
    assert.equal(expired.headers.get('X-Cache-Layer'), 'MEMORY');

    const admin = await loginAs('admin.oti');
    const adjusted = await apiRequest('/api/admin/sections/3/expand', {
      method: 'POST', token: admin, body: { incremento: 5, expectedCapacidad: 20, motivo: 'Prueba de caché' },
    });
    assert.equal(adjusted.status, 200);
    const fresh = await apiRequest('/api/public/schedules');
    assert.equal(fresh.headers.get('X-Cache-Status'), 'MISS');
    assert.equal(fresh.json.data.sections.find((section: { id: number }) => section.id === 3).capacidadMaxima, 25);

    failEdge = true;
    const fallback = await apiRequest('/api/public/structure');
    assert.equal(fallback.status, 200);
    assert.equal(fallback.headers.get('X-Cache-Layer'), 'ORIGIN');
  } finally {
    cleanup();
  }
});

test('la cola recupera fallos de entrega y archiva cada constancia una sola vez', async () => {
  let failQueue = true;
  let failArchive = true;
  const deferred: Promise<unknown>[] = [];
  const deliveries: ReceiptArchiveMessage[] = [];
  const objects = new Map<string, string>();
  const { adapter, apiRequest, loginAs, cleanup, worker, env } = setupTestContext({
    bindings: {
      RECEIPT_QUEUE: {
        async send(event) {
          if (failQueue) throw new Error('Cola no disponible');
          deliveries.push(event);
        },
      },
      RECEIPT_ARCHIVE: {
        async put(key, body, options) {
          if (failArchive) throw new Error('R2 no disponible');
          assert.equal(options.onlyIf.get('If-None-Match'), '*');
          assert.equal(options.httpMetadata.cacheControl, 'private, no-store');
          assert.equal(objects.has(key), false);
          objects.set(key, body);
        },
      },
    },
  });
  try {
    const token = await loginAs('27220452');
    const body = { seccionIds: [2, 4], idempotencyKey: 'cola-matricula-confirmada' };
    const requestOptions = { method: 'POST', token, body, defer: (work: Promise<unknown>) => { deferred.push(work); } };
    const first = await apiRequest('/api/enrollments/confirm', requestOptions);
    assert.equal(first.status, 201);
    await Promise.all(deferred);
    assert.deepEqual(deliveries, []);
    const pending = await adapter.prepare('SELECT enviado_at FROM cola_constancias').first<{ enviado_at: string | null }>();
    assert.equal(pending?.enviado_at, null);

    failQueue = false;
    await adapter.exec('UPDATE cola_constancias SET siguiente_envio = 0');
    await Promise.all([worker.scheduled({}, env), worker.scheduled({}, env)]);
    const id = first.json.receipt.matriculaId;
    assert.deepEqual(deliveries, [{ version: 1, matriculaId: id }]);

    let acks = 0;
    let retries = 0;
    const message = { body: deliveries[0], ack: () => acks++, retry: () => retries++ };
    await worker.queue({ messages: [message] }, env);
    assert.equal(retries, 1);
    assert.equal(acks, 0);
    const read = await apiRequest('/api/enrollments/my-receipt', { token });
    assert.deepEqual(read.json.receipt, first.json.receipt);

    failArchive = false;
    await worker.queue({ messages: [message, message] }, env);
    assert.equal(acks, 2);
    assert.equal(objects.size, 1);
    assert.deepEqual(JSON.parse(objects.get(`constancias/v1/${id}.json`)!), first.json.receipt);

    const replay = await apiRequest('/api/enrollments/confirm', requestOptions);
    assert.equal(replay.status, 200);
    assert.equal(deferred.length, 1);
    assert.equal(await adapter.prepare('SELECT COUNT(*) AS total FROM cola_constancias').first<number>('total'), 1);
  } finally {
    cleanup();
  }
});

test('Integración: autenticación, bloqueo por prerrequisito y matrícula con horarios superpuestos', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const unauth = await apiRequest('/api/offerings');
    assert.equal(unauth.status, 401);

    const studentToken = await loginAs('27220452');
    const forbidden = await apiRequest('/api/admin/overview', { token: studentToken });
    assert.equal(forbidden.status, 403);

    await adapter.exec(`UPDATE periodos_academicos SET codigo = '2026-2' WHERE id = 2;
      UPDATE bloques_oferta SET paridad_semestre = 'PAR' WHERE periodo_id = 2;`);

    // IS-486 (seccion 8) requiere IS-485 (no aprobado para 202100452)
    const prereqFail = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token: studentToken,
      body: { seccionIds: [8], idempotencyKey: 'key-prereq-test-0001' },
    });
    assert.equal(prereqFail.status, 422);
    assert.equal(prereqFail.json.code, 'PRERREQUISITO_PENDIENTE');

    await adapter.exec(`UPDATE periodos_academicos SET codigo = '2025-I' WHERE id = 2;
      UPDATE bloques_oferta SET paridad_semestre = 'IMPAR' WHERE periodo_id = 2;`);

    // Los horarios del lunes de estas dos secciones se superponen.
    const confirmed = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token: studentToken,
      body: { seccionIds: [4, 6], idempotencyKey: 'horarios-superpuestos-prototipo' },
    });
    assert.equal(confirmed.status, 201);
    assert.deepEqual(confirmed.json.receipt.items.map((item: { seccionId: number }) => item.seccionId).sort((a: number, b: number) => a - b), [4, 6]);
  } finally {
    cleanup();
  }
});

test('Integracion: pago PENDIENTE impide confirmar y simulador APROBADO habilita matricula + constancia + idempotencia', async () => {
  const { apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const token = await loginAs('27220452');
    await apiRequest('/api/payments/simulate', { method: 'POST', token, body: { estado: 'PENDIENTE' } });

    // 1. Con pago PENDIENTE rechaza con 422 PAGO_PENDIENTE (CU-05 paso 2.E)
    const blocked = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token,
      body: { seccionIds: [4, 2], idempotencyKey: 'key-pay-block-0001' },
    });
    assert.equal(blocked.status, 422);
    assert.equal(blocked.json.code, 'PAGO_PENDIENTE');

    // 2. Simular pago APROBADO
    const simOk = await apiRequest('/api/payments/simulate', {
      method: 'POST',
      token,
      body: { estado: 'APROBADO' },
    });
    assert.equal(simOk.status, 200);
    assert.equal(simOk.json.payment.estado, 'APROBADO');

    // 3. Confirmar secciones compatibles (IS-483 A [4], IS-489 A [2], DE-481 U [9])
    const idemKey = 'key-idem-202200890-0001';
    const confirm1 = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token,
      body: { seccionIds: [4, 2, 9], idempotencyKey: idemKey },
    });
    assert.equal(confirm1.status, 201);
    assert.equal(confirm1.json.idempotentReplay, false);
    assert.equal(confirm1.json.receipt.totalCreditos, 9);
    const code1 = confirm1.json.receipt.codigoVerificacion;

    // 4. Reintento con mismo idempotencyKey retorna 200 idempotente sin descontar mas vacantes
    const confirm2 = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token,
      body: { seccionIds: [4, 2, 9], idempotencyKey: idemKey },
    });
    assert.equal(confirm2.status, 200);
    assert.equal(confirm2.json.idempotentReplay, true);
    assert.equal(confirm2.json.receipt.codigoVerificacion, code1);

    // 5. Verificar endpoint de constancia
    const receiptRes = await apiRequest('/api/enrollments/my-receipt', { token });
    assert.equal(receiptRes.status, 200);
    assert.equal(receiptRes.json.receipt.codigoVerificacion, code1);
    assert.equal(receiptRes.json.receipt.items.length, 3);
  } finally {
    cleanup();
  }
});

test('Integracion: rollback atomico multi-seccion cuando una seccion tiene 0 vacantes (no altera cupos ni crea matricula)', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const before = await adapter
      .prepare('SELECT vacantes_ocupadas FROM secciones WHERE id = 4')
      .first<{ vacantes_ocupadas: number }>();

    const token = await loginAs('27220452');
    // Seccion 4 (IS-483 A, con vacantes) + Seccion 3 (IS-489 B, 20/20 agotada)
    const res = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token,
      body: { seccionIds: [4, 3], idempotencyKey: 'key-rollback-0001' },
    });
    assert.equal(res.status, 409);
    assert.equal(res.json.code, 'VACANTES_AGOTADAS');

    const after = await adapter
      .prepare('SELECT vacantes_ocupadas FROM secciones WHERE id = 4')
      .first<{ vacantes_ocupadas: number }>();
    assert.equal(after?.vacantes_ocupadas, before?.vacantes_ocupadas);

    const noMatricula = await adapter
      .prepare('SELECT COUNT(*) AS total FROM matriculas WHERE estudiante_id = 1')
      .first<{ total: number }>();
    assert.equal(noMatricula?.total, 0);
  } finally {
    cleanup();
  }
});

test('CA-07: un fallo en el segundo detalle revierte cupos, idempotencia y auditoría de éxito', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const token = await loginAs('27220452');
    const occupancy = () => adapter.prepare(
      'SELECT id, vacantes_ocupadas FROM secciones WHERE id IN (2, 4) ORDER BY id',
    ).all();
    const before = (await occupancy()).results;
    await adapter.exec(`CREATE TRIGGER forzar_error_confirmacion BEFORE INSERT ON detalle_matricula
      WHEN EXISTS (SELECT 1 FROM detalle_matricula WHERE matricula_id = NEW.matricula_id)
      BEGIN SELECT RAISE(ABORT, 'Segundo detalle rechazado por la prueba'); END;`);

    const body = { seccionIds: [2, 4], idempotencyKey: 'ca07-rollback-transaccional' };
    const failed = await apiRequest('/api/enrollments/confirm', { method: 'POST', token, body });
    assert.equal(failed.status, 500);
    assert.deepEqual((await occupancy()).results, before);
    assert.equal(await adapter.prepare('SELECT COUNT(*) AS total FROM matriculas').first<number>('total'), 0);
    assert.equal(await adapter.prepare('SELECT COUNT(*) AS total FROM detalle_matricula').first<number>('total'), 0);
    assert.equal(await adapter.prepare(
      "SELECT COUNT(*) AS total FROM auditoria WHERE accion = 'CONFIRMAR_MATRICULA' AND resultado = 'EXITO'",
    ).first<number>('total'), 0);

    await adapter.exec('DROP TRIGGER forzar_error_confirmacion');
    const confirmed = await apiRequest('/api/enrollments/confirm', { method: 'POST', token, body });
    assert.equal(confirmed.status, 201);
    await adapter.exec("UPDATE horarios SET aula_detalle = 'Aula modificada' WHERE seccion_id = 2");
    const recovery = await apiRequest('/api/enrollments/my-receipt', { token });
    assert.deepEqual(recovery.json.receipt, confirmed.json.receipt);
  } finally {
    cleanup();
  }
});

test('CA-09 y CA-11: límites exactos del turno y bloqueo sin ventana asignada', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const token = await loginAs('27220452');
    const admin = await loginAs('admin.oti');
    const scheduled = await apiRequest('/api/admin/windows', {
      token: admin,
      method: 'PUT',
      body: {
        periodoId: 2,
        cohorte: 'REGULAR',
        condicionAcademica: 'REGULAR',
        inicioIso: '2026-12-02T08:00:00-05:00',
        cierreIso: '2026-12-02T10:00:00-05:00',
        habilitadaOti: true,
      },
    });
    assert.equal(scheduled.status, 200);
    assert.equal((await getStudentTurnInfo(adapter, 1, '2026-12-02T12:59:59.999Z'))?.puedeConfirmar, false);
    assert.equal((await getStudentTurnInfo(adapter, 1, '2026-12-02T13:00:00Z'))?.puedeConfirmar, true);
    assert.equal((await getStudentTurnInfo(adapter, 1, '2026-12-02T15:00:00Z'))?.puedeConfirmar, false);
    await adapter.exec("DELETE FROM ventanas_matricula WHERE periodo_id = 2 AND condicion_academica = 'REGULAR'");

    const offer = await apiRequest('/api/offerings', { token });
    assert.deepEqual(offer.json.data.sections, []);
    assert.deepEqual(offer.json.data.courses, []);
    assert.deepEqual((await apiRequest('/api/offerings/alternatives?cursoId=5', { token })).json.data.alternatives, []);
    const selection = await apiRequest('/api/enrollments/validate', { method: 'POST', token, body: { seccionIds: [2] } });
    assert.equal(selection.json.code, 'VENTANA_CERRADA');
    const confirmed = await apiRequest('/api/enrollments/confirm', {
      method: 'POST', token, body: { seccionIds: [2], idempotencyKey: 'turno-no-asignado' },
    });
    assert.equal(confirmed.json.code, 'VENTANA_CERRADA');
    const profile = (await apiRequest('/api/auth/me', { token })).json.profile;
    assert.equal(profile.periodoCodigo, '2025-I');
    assert.equal(profile.creditosObligatorios, 19);
  } finally {
    cleanup();
  }
});

test('OTI puede programar y editar un turno en Lima con auditoría y sin afectar a otro grupo', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const admin = await loginAs('admin.oti');
    const regular = await loginAs('27220452');
    const tercio = await loginAs('27200108');
    const day = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const window = {
      periodoId: 2,
      cohorte: 'REGULAR',
      condicionAcademica: 'REGULAR',
      inicioIso: `${day}T08:00:00-05:00`,
      cierreIso: `${day}T10:00:00-05:00`,
      habilitadaOti: true,
    };
    const save = (body: unknown, token = admin) => apiRequest('/api/admin/windows', { token, method: 'PUT', body });
    const list = () => apiRequest('/api/admin/windows?periodoId=2', { token: admin });
    const selected = async () => (await list()).json.windows.find(
      (item: { cohorte: string; condicionAcademica: string }) =>
        item.cohorte === 'REGULAR' && item.condicionAcademica === 'REGULAR',
    );
    const portal = () => apiRequest('/api/public/portal');
    const before = await portal();
    assert.equal(before.status, 200);
    assert.equal((await portal()).headers.get('X-Cache-Status'), 'HIT');
    assert.equal((await save(window, regular)).status, 403);
    assert.equal((await apiRequest('/api/admin/windows?periodoId=2', { token: regular })).status, 403);
    assert.equal((await save({ ...window, periodoId: 9999 })).status, 404);
    assert.equal((await apiRequest('/api/admin/windows?periodoId=0', { token: admin })).status, 400);
    assert.equal((await save({ ...window, inicioIso: '2090-02-30T08:00:00-05:00', cierreIso: '2090-03-04T10:00:00-05:00' })).json.code,
      'VENTANA_FECHAS_INVALIDAS');
    assert.equal((await save({ ...window, cierreIso: window.inicioIso })).json.code, 'VENTANA_FECHAS_INVALIDAS');
    assert.equal((await save({ ...window, habilitadaOti: 'false' })).json.code, 'VENTANA_ESTADO_INVALIDO');

    const previous = await selected();
    assert.equal((await save(window)).status, 200);
    const scheduled = await selected();
    assert.equal(scheduled.id, previous.id);
    assert.equal(scheduled.inicioIso, window.inicioIso);
    assert.equal(scheduled.cierreIso, window.cierreIso);
    assert.equal(scheduled.estado, 'PROGRAMADO');
    const after = await portal();
    assert.notEqual(after.headers.get('X-Cache-Status'), 'HIT');
    assert.deepEqual(after.json.data.turnos.find((item: { id: number }) => item.id === scheduled.id), {
      id: scheduled.id,
      condicionAcademica: 'REGULAR',
      cohorte: 'REGULAR',
      inicioIso: window.inicioIso,
      cierreIso: window.cierreIso,
    });
    assert.equal((await apiRequest('/api/academic/my-turn', { token: regular })).json.turn.estadoTurno, 'PREVIO');
    assert.deepEqual((await apiRequest('/api/offerings', { token: regular })).json.data.sections, []);
    assert.equal((await apiRequest('/api/academic/my-turn', { token: tercio })).json.turn.estadoTurno, 'ABIERTO');

    assert.equal((await save({ ...window, habilitadaOti: false })).status, 200);
    assert.equal((await selected()).estado, 'DESHABILITADO');
    assert.ok((await portal()).json.data.turnos.every((item: { id: number }) => item.id !== scheduled.id));
    const audits = await adapter.prepare(`SELECT detalle_json FROM auditoria
      WHERE accion = 'CONFIGURAR_VENTANA_MATRICULA' AND entidad_id = '2:REGULAR:REGULAR' ORDER BY id`).all<{ detalle_json: string }>();
    assert.deepEqual(audits.results.map((item) => JSON.parse(item.detalle_json).habilitadaOti), [true, false]);

    await adapter.exec(`CREATE TRIGGER prueba_fallo_auditoria_turno BEFORE INSERT ON auditoria
      WHEN NEW.accion = 'CONFIGURAR_VENTANA_MATRICULA'
      BEGIN SELECT RAISE(ABORT, 'FALLO_AUDITORIA_PRUEBA'); END;`);
    assert.equal((await save(window)).status, 500);
    assert.equal((await selected()).estado, 'DESHABILITADO');
    const closed = await apiRequest('/api/admin/periods/2/status', { token: admin, method: 'PATCH', body: { estado: 'CERRADO' } });
    assert.equal(closed.status, 200);
    const afterClose = await portal();
    assert.equal(afterClose.status, 200);
    assert.equal(afterClose.json.data.periodo.estado, 'CERRADO');
    assert.deepEqual(afterClose.json.data.turnos, []);
    const schedules = await apiRequest('/api/public/schedules');
    assert.equal(schedules.status, 200);
    assert.deepEqual(schedules.json.data.sections, []);
  } finally {
    cleanup();
  }
});

test('Integracion: carrera de ultima vacante (25 estudiantes compitiendo por 5 cupos de IS-480 K)', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext({ even: true });
  try {
    const tokens: string[] = [];
    for (let i = 1; i <= 25; i++) {
      const code = `est.carga${String(i).padStart(2, '0')}`;
      tokens.push(await loginAs(code));
    }

    const responses = await Promise.all(
      tokens.map((token, idx) =>
        apiRequest('/api/enrollments/confirm', {
          method: 'POST',
          token,
          body: {
            seccionIds: [12], // IS-480 K (capacidad_maxima = 5, vacantes_ocupadas = 0)
            idempotencyKey: `race-last-vacancy-${idx + 1}`,
          },
        }),
      ),
    );

    const createdCount = responses.filter((r) => r.status === 201).length;
    const conflictCount = responses.filter(
      (r) => r.status === 409 && r.json.code === 'VACANTES_AGOTADAS',
    ).length;

    assert.equal(createdCount, 5, 'Deben confirmarse exactamente 5 vacantes');
    assert.equal(conflictCount, 20, 'Los otros 20 deben recibir 409 VACANTES_AGOTADAS');

    const secRow = await adapter
      .prepare('SELECT capacidad_maxima, vacantes_ocupadas FROM secciones WHERE id = 12')
      .first<{ capacidad_maxima: number; vacantes_ocupadas: number }>();
    assert.equal(secRow?.vacantes_ocupadas, 5);
    assert.equal(secRow?.capacidad_maxima, 5);

    const detailCount = await adapter
      .prepare('SELECT COUNT(*) AS total FROM detalle_matricula WHERE seccion_id = 12')
      .first<{ total: number }>();
    assert.equal(detailCount?.total, 5);
  } finally {
    cleanup();
  }
});

test('Catálogo curricular de las 31 escuelas: serie, paridad, sigla de la fuente y asignaturas sin semestre', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const coverage = await adapter.prepare(`
      SELECT COUNT(DISTINCT pe.id) AS planes, COUNT(DISTINCT e.id) AS escuelas,
             SUM(CASE WHEN pc.ubicacion_confirmada = 1 AND (
               pc.serie <> ((pc.ciclo + 1) / 2) * 100 OR pc.serie > e.serie_maxima OR
               pc.paridad_semestre <> CASE WHEN pc.ciclo % 2 = 0 THEN 'PAR' ELSE 'IMPAR' END
             ) THEN 1 ELSE 0 END) AS incoherentes
      FROM plan_cursos pc JOIN planes_estudio pe ON pe.id = pc.plan_id
      JOIN programas p ON p.id = pe.programa_id JOIN escuelas e ON e.id = p.escuela_id
    `).first<{ planes: number; escuelas: number; incoherentes: number }>();
    assert.deepEqual(coverage, { planes: 39, escuelas: 31, incoherentes: 0 });
    const admin = await loginAs('admin.oti');
    const getCourse = async (planId: number, code: string) => {
      const response = await apiRequest(`/api/admin/overview?planId=${planId}`, { token: admin });
      assert.equal(response.status, 200);
      const course = response.json.data.cursos.find((item: { codigo: string }) => item.codigo === code);
      assert.ok(course, `Falta ${code} en el plan ${planId}`);
      return course;
    };

    const agronomy = await getCourse(9, 'PV-841');
    assert.deepEqual([agronomy.serie, agronomy.ciclo, agronomy.paridadSemestre], [500, 9, 'IMPAR']);
    const veterinary = await getCourse(11, 'MV-691');
    assert.deepEqual([veterinary.serie, veterinary.ciclo, veterinary.paridadSemestre], [600, 11, 'IMPAR']);
    const psychology = await getCourse(22, 'PS-862');
    assert.deepEqual([psychology.serie, psychology.ciclo, psychology.paridadSemestre], [400, 8, 'PAR']);
    assert.equal((await getCourse(22, 'PS-561*')).nombre, 'Ética y Deontología');
    assert.equal((await getCourse(24, 'AQ-281')).nombre, 'Prehistoria I');
    assert.equal((await getCourse(32, 'AQ-281')).nombre, 'Arqueología Peruana I');

    const pending = await getCourse(26, 'S/S');
    assert.equal(pending.ubicacionConfirmada, false);
    assert.deepEqual([pending.serie, pending.ciclo, pending.paridadSemestre], [null, null, null]);
    const publicCatalog = await apiRequest('/api/public/schedules?planId=26');
    assert.equal(publicCatalog.status, 200);
    assert.ok(publicCatalog.json.data.courses.every((item: { cursoId: number }) => item.cursoId !== pending.id));
    const manualSection = await apiRequest('/api/admin/sections', {
      method: 'POST', token: admin,
      body: {
        cursoId: pending.id, escuelaId: 26, codigoSeccion: 'A', docente: 'Docente', aula: 'Aula',
        capacidadMaxima: 30, horarios: [{ diaSemana: 'LUNES', horaInicio: '08:00', horaFin: '10:00', tipoSesion: 'TEORIA' }],
      },
    });
    assert.equal(manualSection.json.code, 'CURSO_FUERA_DE_MALLA');
    await assert.rejects(
      adapter.prepare("UPDATE plan_cursos SET paridad_semestre = 'PAR' WHERE plan_id = 9 AND curso_id = ?").bind(agronomy.id).run(),
      /UBICACION_CURRICULAR_INVALIDA/,
    );
    const invalidCourse = await apiRequest('/api/admin/courses', {
      method: 'POST', token: admin,
      body: { planId: 9, codigo: 'AG-TEST', nombre: 'Validación de catálogo', creditos: 3, serie: 400, ciclo: 7, paridadSemestre: 'PAR' },
    });
    assert.equal(invalidCourse.status, 400);
    assert.match(invalidCourse.json.message, /ciclo no coincide/i);

    const intake = { periodoId: 2, escuelaId: 22, planId: 22, series: [100], cohorte: 'INGRESANTE' };
    const prepared = await apiRequest('/api/admin/offer-blocks/prepare', { method: 'POST', token: admin, body: intake });
    assert.equal(prepared.status, 201);
    assert.equal(prepared.json.data.cursosPreparados, 5);
    const published = await apiRequest('/api/admin/offer-blocks/publish', { method: 'POST', token: admin, body: intake });
    assert.equal(published.status, 200);
    assert.equal(published.json.data.totalSeccionesPublicadas, 10);
  } finally {
    cleanup();
  }
});

test('OTI confirma una sola vez el ciclo pendiente del plan y conserva la decisión al recargar la semilla', async () => {
  const { adapter, loginAs, apiRequest, cleanup } = setupTestContext();
  try {
    const admin = await loginAs('admin.oti');
    const student = await loginAs('27220452');
    const confirm = (token: string, ciclo: number, planId = 3) =>
      apiRequest('/api/admin/courses/confirm-cycle', {
        method: 'POST', token, body: { planId, cursoId: 630, ciclo },
      });
    assert.equal((await confirm(student, 4)).status, 403);
    assert.equal((await confirm(admin, 4, 1)).status, 404);
    assert.equal((await confirm(admin, 1.5)).status, 400);
    assert.equal((await confirm(admin, 15)).status, 400);
    await apiRequest('/api/public/schedules?planId=3');
    assert.equal((await confirm(admin, 4)).status, 200);
    assert.equal((await confirm(admin, 5)).status, 409);
    const audit = await adapter.prepare("SELECT detalle_json FROM auditoria WHERE accion = 'CONFIRMAR_CICLO'").all<{detalle_json: string}>();
    assert.equal(audit.results.length, 1);
    assert.equal(JSON.parse(audit.results[0]!.detalle_json).ciclo, 4);
    const catalog = await apiRequest('/api/public/schedules?planId=3');
    assert.ok(catalog.json.data.courses.some((course: { cursoId: number }) => course.cursoId === 630));
    await adapter.exec(readFileSync('database/seed/0002_seed_estructura_unsch.sql', 'utf8'));
    const row = await adapter.prepare('SELECT ciclo, serie, paridad_semestre, ubicacion_confirmada FROM plan_cursos WHERE plan_id = 3 AND curso_id = 630').first();
    assert.deepEqual(row, { ciclo: 4, serie: 200, paridad_semestre: 'PAR', ubicacion_confirmada: 1 });
  } finally {
    cleanup();
  }
});

test('Integracion: estructura completa 9 facultades, 31 escuelas y 39 planes UNSCH + series 100-700', async () => {
  const { apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const est1 = await apiRequest('/api/catalog/estructura');
    assert.equal(est1.status, 200);
    assert.equal(est1.headers.get('X-Cache-Status'), 'MISS');
    const facultades = est1.json.data as Array<{
      id: number;
      codigo: string;
      escuelas: Array<{
        id: number;
        codigo: string;
        serieMaxima: number;
        planActivoId: number;
        totalCursos: number;
        planes?: Array<{ planId: number; programaNombre: string; totalCursos: number }>;
      }>;
    }>;
    assert.equal(facultades.length, 9);
    const allSchools = facultades.flatMap((f) => f.escuelas);
    assert.equal(allSchools.length, 31);

    const totalPlans = allSchools.reduce((acc, s) => acc + (s.planes?.length ?? 1), 0);
    assert.equal(totalPlans, 39, 'Deben existir exactamente 39 planes/especialidades oficiales');
    assert.ok(
      allSchools.every((s) => s.totalCursos >= 50),
      'Las 31 escuelas deben contar con >= 50 asignaturas cargadas de planes_estudio_unsch_por_series.md',
    );

    assert.equal(allSchools.find((s) => s.codigo === 'EPIS')?.serieMaxima, 500);
    assert.equal(allSchools.find((s) => s.codigo === 'EPARQ')?.serieMaxima, 500);
    assert.equal(allSchools.find((s) => s.codigo === 'EPMV')?.serieMaxima, 600);
    assert.equal(allSchools.find((s) => s.codigo === 'EPOB')?.serieMaxima, 600);
    assert.equal(allSchools.find((s) => s.codigo === 'EPFB')?.serieMaxima, 600);
    assert.equal(allSchools.find((s) => s.codigo === 'EPDE')?.serieMaxima, 600);
    const medSchool = allSchools.find((s) => s.codigo === 'EPMH');
    assert.equal(medSchool?.serieMaxima, 700);

    const est2 = await apiRequest('/api/catalog/estructura');
    assert.equal(est2.headers.get('X-Cache-Status'), 'HIT');

    const adminToken = await loginAs('admin.oti');

    // Intentar registrar Serie 700 en Ingenieria de Sistemas (planId 1, serieMaxima 500) debe fallar
    const outOfRange = await apiRequest('/api/admin/courses', {
      method: 'POST',
      token: adminToken,
      body: {
        codigo: 'IS-701',
        nombre: 'Curso Invalido Serie 700',
        creditos: 4,
        serie: 700,
        paridadSemestre: 'IMPAR',
        planId: 1,
        tipo: 'OBLIGATORIO',
        horasTeoria: 2,
        horasPractica: 2,
        horasLaboratorio: 0,
      },
    });
    assert.equal(outOfRange.status, 400);
    assert.equal(outOfRange.json.code, 'SERIE_FUERA_DE_RANGO');

    // Registrar Serie 700 en Medicina Humana (EPMH) debe aprobarse
    const medOk = await apiRequest('/api/admin/courses', {
      method: 'POST',
      token: adminToken,
      body: {
        codigo: 'MH-705',
        nombre: 'Internado Comunitario Rural',
        creditos: 6,
        serie: 700,
        paridadSemestre: 'PAR',
        planId: medSchool!.planActivoId,
        tipo: 'OBLIGATORIO',
        horasTeoria: 2,
        horasPractica: 8,
        horasLaboratorio: 0,
      },
    });
    assert.equal(medOk.status, 201);

    // Filtrar overview por Facultad FCS (6), Escuela EPMH (21) y Serie 700 -> verifica MH-781/MH-782 reales (20 cr.)
    const medOverview = await apiRequest('/api/admin/overview?facultadId=6&escuelaId=21&serie=700', {
      token: adminToken,
    });
    assert.equal(medOverview.status, 200);
    assert.equal(medOverview.json.data.facultades.length, 9);
    const mh781 = medOverview.json.data.cursos.find((c: { codigo: string }) => c.codigo === 'MH-781');
    const mh782 = medOverview.json.data.cursos.find((c: { codigo: string }) => c.codigo === 'MH-782');
    assert.equal(mh781?.nombre, 'Internado Médico I');
    assert.equal(mh781?.creditos, 20);
    assert.equal(mh782?.nombre, 'Internado Médico II');
    assert.equal(mh782?.creditos, 20);
    assert.ok(medOverview.json.data.cursos.some((c: { codigo: string }) => c.codigo === 'MH-705'));
    assert.ok(
      medOverview.json.data.cursos.every((c: { serie: number }) => c.serie === 700),
      'Todos los cursos filtrados deben pertenecer a Serie 700',
    );

    // Aislamiento de secciones en cursos compartidos (LE-181 en EPIS vs otras escuelas)
    const le181Res = await apiRequest('/api/admin/overview?planId=1&serie=100', { token: adminToken });
    const le181Curso = le181Res.json.data.cursos.find((c: { codigo: string }) => c.codigo === 'LE-181');
    assert.ok(le181Curso, 'LE-181 debe existir en el plan de EPIS');

    const secEpis = await apiRequest('/api/admin/sections', {
      method: 'POST',
      token: adminToken,
      body: {
        cursoId: le181Curso.id,
        escuelaId: 1,
        codigoSeccion: 'G1',
        docente: 'Docente EPIS LE-181',
        aula: 'Aula EPIS 101',
        capacidadMaxima: 30,
        horarios: [{ diaSemana: 'LUNES', horaInicio: '14:00', horaFin: '16:00', tipoSesion: 'TEORIA', aulaDetalle: 'Aula EPIS 101' }],
      },
    });
    assert.equal(secEpis.status, 201);

    const secEpim = await apiRequest('/api/admin/sections', {
      method: 'POST',
      token: adminToken,
      body: {
        cursoId: le181Curso.id,
        escuelaId: 3,
        codigoSeccion: 'G1',
        docente: 'Docente EPIM LE-181',
        aula: 'Aula EPIM 101',
        capacidadMaxima: 30,
        horarios: [{ diaSemana: 'MARTES', horaInicio: '14:00', horaFin: '16:00', tipoSesion: 'TEORIA', aulaDetalle: 'Aula EPIM 101' }],
      },
    });
    assert.equal(secEpim.status, 201, 'Debe permitir abrir sección G1 del curso compartido en otra escuela');

    const pubEpis = await apiRequest('/api/catalog/public-offerings?planId=1');
    const pubEpim = await apiRequest('/api/catalog/public-offerings?planId=3');
    assert.ok(
      pubEpis.json.data.sections.every((s: { escuelaId: number | null }) => s.escuelaId === 1 || s.escuelaId === null),
      'Oferta de EPIS no debe filtrar secciones de otras escuelas',
    );
    assert.ok(
      pubEpim.json.data.sections.every((s: { escuelaId: number | null }) => s.escuelaId === 3 || s.escuelaId === null),
      'Oferta de EPIM no debe filtrar secciones de otras escuelas',
    );
    assert.ok(
      pubEpis.json.data.sections.some((s: { cursoCodigo: string; codigoSeccion: string; docente: string }) => s.cursoCodigo === 'LE-181' && s.codigoSeccion === 'G1' && s.docente === 'Docente EPIS LE-181'),
    );
    assert.ok(
      !pubEpis.json.data.sections.some((s: { docente: string }) => s.docente === 'Docente EPIM LE-181'),
    );
  } finally {
    cleanup();
  }
});

test('Integracion (IT-D1-03): 30 estudiantes compitiendo por 1 sola vacante (1 exito 201 y 29 rechazos 409)', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext({ even: true });
  try {
    // Reducir la seccion 12 (IS-480 K) a exactamente 1 vacante y preparar 30 estudiantes con pago APROBADO
    await adapter
      .prepare('UPDATE secciones SET capacidad_maxima = 1, vacantes_ocupadas = 0 WHERE id = 12')
      .run();

    // Preparar 5 cuentas adicionales de carga con codigo UNSCH de 8 digitos (prefijo 27 = EPIS) y perfil de periodo
    const sampleUser = await adapter
      .prepare("SELECT password_hash FROM usuarios WHERE username = 'est.carga01' LIMIT 1")
      .first<{ password_hash: string }>();
    assert.ok(sampleUser?.password_hash);

    for (let i = 26; i <= 30; i++) {
      const uname = `est.carga${String(i).padStart(2, '0')}`;
      const code = `272499${String(i).padStart(2, '0')}`;
      const dni = `799999${String(i).padStart(2, '0')}`;
      await adapter
        .prepare(
          `INSERT INTO usuarios (username, email, password_hash, rol, nombre_completo, activo)
           VALUES (?, ?, ?, 'ESTUDIANTE', ?, 1)`,
        )
        .bind(uname, `${uname}@unsch.edu.pe`, sampleUser.password_hash, `Estudiante Carga ${i}`)
        .run();
      const u = await adapter
        .prepare('SELECT id FROM usuarios WHERE username = ? LIMIT 1')
        .bind(uname)
        .first<{ id: number }>();
      await adapter
        .prepare(
          `INSERT INTO estudiantes (usuario_id, codigo_estudiante, dni, programa_id, plan_id, anio_ingreso, periodo_ingreso, ciclo_actual, serie_actual, promedio_ponderado, condicion_academica)
           VALUES (?, ?, ?, 1, 1, 2024, '2024-I', 7, 400, 14.0, 'REGULAR')`,
        )
        .bind(u!.id, code, dni)
        .run();
      const est = await adapter
        .prepare('SELECT id FROM estudiantes WHERE usuario_id = ? LIMIT 1')
        .bind(u!.id)
        .first<{ id: number }>();
      await adapter
        .prepare(
          `INSERT INTO perfil_academico_periodo (estudiante_id, periodo_id, plan_id, serie, ciclo, condicion_academica)
           VALUES (?, 2, 1, 400, 7, 'REGULAR')`,
        )
        .bind(est!.id)
        .run();
      await adapter
        .prepare(
          `INSERT INTO pagos (estudiante_id, periodo_id, codigo_operacion, concepto, monto, estado, pasarela)
           VALUES (?, 2, ?, 'Derecho de Matricula 2025-I', 47.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY')`,
        )
        .bind(est!.id, `BN-2025-I-LOAD-${i}`)
        .run();
      await adapter
        .prepare(
          `INSERT INTO kardex_aprobados (estudiante_id, curso_id, periodo_codigo, nota)
           SELECT ?, k.curso_id, k.periodo_codigo, k.nota
           FROM kardex_aprobados k
           JOIN estudiantes e ON e.id = k.estudiante_id
           JOIN usuarios u ON u.id = e.usuario_id
           WHERE u.username = 'est.carga01'`,
        )
        .bind(est!.id)
        .run();
    }

    const tokens: string[] = [];
    for (let i = 1; i <= 30; i++) {
      tokens.push(await loginAs(`est.carga${String(i).padStart(2, '0')}`));
    }

    const responses = await Promise.all(
      tokens.map((token, idx) =>
        apiRequest('/api/enrollments/confirm', {
          method: 'POST',
          token,
          body: {
            seccionIds: [12],
            idempotencyKey: `it-d1-03-single-seat-${idx + 1}`,
          },
        }),
      ),
    );

    const created = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409 && r.json.code === 'VACANTES_AGOTADAS');
    assert.equal(created.length, 1, 'Solo 1 estudiante debe obtener la unica vacante');
    assert.equal(conflicts.length, 29, 'Los otros 29 deben recibir 409 VACANTES_AGOTADAS');

    const secRow = await adapter
      .prepare('SELECT capacidad_maxima, vacantes_ocupadas FROM secciones WHERE id = 12')
      .first<{ capacidad_maxima: number; vacantes_ocupadas: number }>();
    assert.equal(secRow?.capacidad_maxima, 1);
    assert.equal(secRow?.vacantes_ocupadas, 1);

    const detailCount = await adapter
      .prepare('SELECT COUNT(*) AS total FROM detalle_matricula WHERE seccion_id = 12')
      .first<{ total: number }>();
    assert.equal(detailCount?.total, 1);
  } finally {
    cleanup();
  }
});

test('Integracion: cabecera Idempotency-Key, conflicto por distinta huella (409) y revocacion de sesion (logout)', async () => {
  const { apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const token = await loginAs('27220452');

    // Confirmar usando cabecera Idempotency-Key (sin pasarla en body)
    const idemHeader = 'hdr-idem-202100452-001';
    const ok1 = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token,
      headers: { 'Idempotency-Key': idemHeader },
      body: { seccionIds: [4, 2] },
    });
    assert.equal(ok1.status, 201);

    // Misma clave y misma huella en distinto orden -> 200 idempotente
    const replay = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token,
      headers: { 'Idempotency-Key': idemHeader },
      body: { seccionIds: [2, 4] },
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.json.idempotentReplay, true);

    // Misma clave con diferente seleccion -> 409 IDEMPOTENCY_CONFLICT
    const conflict = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token,
      headers: { 'Idempotency-Key': idemHeader },
      body: { seccionIds: [4, 9] },
    });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.json.code, 'IDEMPOTENCY_CONFLICT');

    // Revocar sesion con POST /api/auth/logout -> token queda invalidado
    const meBefore = await apiRequest('/api/auth/me', { token });
    assert.equal(meBefore.status, 200);

    const logoutRes = await apiRequest('/api/auth/logout', { method: 'POST', token });
    assert.equal(logoutRes.status, 200);
    assert.equal(logoutRes.json.revoked, true);

    const meAfter = await apiRequest('/api/auth/me', { token });
    assert.equal(meAfter.status, 401);
  } finally {
    cleanup();
  }
});

test('Integracion: flujo Izipay Sandbox (orden, firma HMAC, rechazo, incierto, aprobacion, duplicado y titularidad)', async () => {
  const { apiRequest, loginAs, cleanup } = setupTestContext({ paymentMode: 'IZIPAY_SANDBOX' });
  try {
    const tokenOwner = await loginAs('27220890');
    const tokenOther = await loginAs('27220452');
    assert.equal((await apiRequest('/api/payments/simulator/checkout', {
      method: 'POST', token: tokenOwner, body: { action: 'start', method: 'YAPE' },
    })).json.code, 'SIMULADOR_DESHABILITADO');

    // 1. Crear orden de pago desde el servidor
    const orderRes = await apiRequest('/api/payments/orders', {
      method: 'POST',
      token: tokenOwner,
    });
    assert.equal(orderRes.status, 201);
    let order = orderRes.json.order;
    const checkout = orderRes.json.checkout;
    assert.equal(order.estado, 'PENDIENTE');
    assert.equal(checkout.currency, 'PEN');

    // 2. Titularidad: otra cuenta no puede consultar esta orden
    const forbiddenOrder = await apiRequest(`/api/payments/orders/${order.id}`, {
      token: tokenOther,
    });
    assert.equal(forbiddenOrder.status, 403);

    const ownOrder = await apiRequest(`/api/payments/orders/${order.orderNumber}`, {
      token: tokenOwner,
    });
    assert.equal(ownOrder.status, 200);
    assert.equal(ownOrder.json.order.orderNumber, order.orderNumber);

    async function signResult(status: string, amount = order.monto, txId = 'TXN-001') {
      const payloadHttp = JSON.stringify({
        code: status,
        transactionId: txId,
        response: {
          merchant: { merchantCode: checkout.merchantCode },
          order: [{ orderNumber: order.orderNumber, amount: amount.toFixed(2), currency: 'PEN' }],
        },
      });
      const digest = await computeHmacSha256Hex(payloadHttp, TEST_IZIPAY_HASH_KEY);
      return { payloadHttp, signature: Buffer.from(digest, 'hex').toString('base64') };
    }

    const validResult = await signResult('00');
    const badSig = await apiRequest('/api/payments/izipay/result', {
      method: 'POST',
      body: { ...validResult, signature: '0'.repeat(64) },
    });
    assert.equal(badSig.status, 401);
    assert.equal(badSig.json.code, 'FIRMA_INVALIDA');

    // 4. Discrepancia de monto -> 400 DISCREPANCIA_ORDEN
    const badAmount = await apiRequest('/api/payments/izipay/result', {
      method: 'POST',
      body: await signResult('00', 1.0, 'TXN-TAMPER-001'),
    });
    assert.equal(badAmount.status, 400);
    assert.equal(badAmount.json.code, 'DISCREPANCIA_ORDEN');

    // 5. Resultado incierto permanece PENDIENTE
    const uncertain = await apiRequest('/api/payments/izipay/result', {
      method: 'POST',
      body: await signResult('021', order.monto, 'TXN-UNC-001'),
    });
    assert.equal(uncertain.status, 200);
    assert.equal(uncertain.json.order.estado, 'PENDIENTE');

    const pendingRetry = await apiRequest('/api/payments/orders', { method: 'POST', token: tokenOwner });
    assert.equal(pendingRetry.json.order.id, order.id);
    assert.equal(await apiRequest('/api/payments/simulate', {
      method: 'POST', token: tokenOwner, body: { estado: 'APROBADO' },
    }).then((result) => result.status), 403);

    // 6. Resultado rechazado actualiza a RECHAZADO
    const declined = await apiRequest('/api/payments/izipay/result', {
      method: 'POST',
      body: await signResult('DECLINED', order.monto, 'TXN-UNC-001'),
    });
    assert.equal(declined.status, 200);
    assert.equal(declined.json.order.estado, 'RECHAZADO');
    assert.equal(declined.json.payment.estado, 'RECHAZADO');

    const nextAttempt = await apiRequest('/api/payments/orders', { method: 'POST', token: tokenOwner });
    assert.notEqual(nextAttempt.json.order.id, order.id);
    order = nextAttempt.json.order;

    // 7. Resultado aprobado actualiza orden y pagos a APROBADO
    const approved = await apiRequest('/api/payments/izipay/result', {
      method: 'POST',
      body: await signResult('00', order.monto, 'TXN-OK-001'),
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.json.duplicate, false);
    assert.equal(approved.json.order.estado, 'APROBADO');
    assert.equal(approved.json.payment.estado, 'APROBADO');

    // 8. Notificacion duplicada conserva estado APROBADO valido
    const dup = await apiRequest('/api/payments/izipay/result', {
      method: 'POST',
      body: await signResult('00', order.monto, 'TXN-OK-001'),
    });
    assert.equal(dup.status, 200);
    assert.equal(dup.json.duplicate, true);
    assert.equal(dup.json.order.estado, 'APROBADO');
    assert.equal(dup.json.payment.estado, 'APROBADO');
  } finally {
    cleanup();
  }
});

test('Checkout Sandbox: reserva la orden, solicita el token y aprueba solo la transacción firmada correspondiente', async (t) => {
  const merchantCode = '4009999';
  const apiKey = 'api-key-solo-prueba';
  const keyRSA = 'rsa-solo-prueba';
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext({
    paymentMode: 'IZIPAY_SANDBOX',
    bindings: { IZIPAY_MERCHANT_CODE: merchantCode, IZIPAY_API_KEY: apiKey, IZIPAY_PUBLIC_KEY: keyRSA },
  });
  const calls: Array<{ url: string; transactionId: string | null; body: Record<string, string> }> = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push({
      url, transactionId: new Headers(init.headers).get('transactionId'),
      body: JSON.parse(String(init.body)),
    });
    return calls.length === 1 ? new Response(null, { status: 502 }) :
      Response.json({ code: '00', response: { token: 'token-sandbox-sintetico' } });
  });
  try {
    const student = await loginAs('27220452');
    const admin = await loginAs('admin.oti');
    const checkoutPath = '/api/payments/izipay/checkout';
    const start = (token?: string) => apiRequest(checkoutPath, {
      method: 'POST', token, https: true, body: { amount: 0.01 },
    });
    assert.equal((await start()).status, 401);
    assert.equal((await start(admin)).status, 403);
    assert.equal(calls.length, 0);
    const me = () => apiRequest('/api/payments/my-status', { token: student });
    assert.equal((await me()).json.payment.izipayDisponible, true);

    await adapter.exec(`INSERT INTO ordenes_pago
      (order_number, estudiante_id, periodo_id, monto, moneda, ambiente, comercio_id)
      VALUES ('ORD-LEGACY-CHECKOUT-2025-I', 1, 2, 120.00, 'PEN', 'IZIPAY_SANDBOX', '4001834')`);
    const stale = await apiRequest(checkoutPath, { method: 'POST', token: student, https: true, body: { montoEsperado: 120 } });
    assert.equal(stale.json.code, 'ESQUELA_ACTUALIZADA');
    assert.equal(calls.length, 0);
    const failed = await start(student);
    assert.equal(failed.status, 502);
    assert.equal((await me()).json.payment.checkoutEnProceso, false);

    const contenders = await Promise.all([start(student), start(student)]);
    const started = contenders.find((response) => response.status === 201);
    assert.ok(started);
    assert.equal(contenders.find((response) => response.status === 409)?.json.code, 'PAGO_EN_PROCESO');
    assert.equal(calls.length, 2);
    const call = calls[1]!;
    const checkout = started.json.checkout;
    assert.equal(call.url, 'https://sandbox-api-pw.izipay.pe/security/v1/Token/Generate');
    assert.equal(checkout.config.transactionId, call.transactionId);
    assert.match(checkout.config.order.dateTimeTransaction, /^\d{16}$/);
    assert.match(checkout.config.order.orderNumber, /^[A-Z0-9]{5,15}$/);
    assert.deepEqual(call.body, {
      requestSource: 'ECOMMERCE', merchantCode, orderNumber: checkout.config.order.orderNumber, publicKey: apiKey, amount: '47.00',
    });
    assert.equal(checkout.authorization, 'token-sandbox-sintetico');
    assert.equal(checkout.keyRSA, keyRSA);
    assert.equal(checkout.config.urlIPN, 'https://localhost/api/payments/izipay/result');
    assert.ok(!JSON.stringify(started.json).includes(apiKey));
    assert.ok(!JSON.stringify(started.json).includes(TEST_IZIPAY_HASH_KEY));
    assert.equal((await me()).json.payment.estado, 'PENDIENTE');
    assert.equal((await me()).json.payment.checkoutEnProceso, true);

    const notify = async (code: string, transactionId: string) => {
      const payloadHttp = JSON.stringify({
        code, transactionId,
        response: { merchant: { merchantCode }, order: [{ orderNumber: call.body.orderNumber, amount: '47.00', currency: 'PEN' }] },
      });
      const signature = Buffer.from(await computeHmacSha256Hex(payloadHttp, TEST_IZIPAY_HASH_KEY), 'hex').toString('base64');
      return apiRequest('/api/payments/izipay/result', { method: 'POST', body: { payloadHttp, signature } });
    };
    assert.equal((await notify('00', 'otra-transaccion')).json.code, 'TRANSACCION_INCONSISTENTE');
    assert.equal((await notify('021', checkout.config.transactionId)).json.order.estado, 'PENDIENTE');
    assert.equal((await start(student)).json.code, 'PAGO_EN_PROCESO');
    assert.equal((await notify('00', checkout.config.transactionId)).json.order.estado, 'APROBADO');
    assert.equal((await notify('00', checkout.config.transactionId)).json.duplicate, true);
    assert.equal((await me()).json.payment.estado, 'APROBADO');
    assert.equal((await start(student)).json.code, 'PAGO_YA_APROBADO');
  } finally {
    cleanup();
  }
});

test('Integracion: rutas alias del contrato SDD (/api/public/structure, /api/public/schedules, /api/academic/eligible-courses, /api/admin/audit-logs)', async () => {
  const { apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const structRes = await apiRequest('/api/public/structure');
    assert.equal(structRes.status, 200);
    assert.equal(structRes.json.data.length, 9);

    const schedRes = await apiRequest('/api/public/schedules?planId=1');
    assert.equal(schedRes.status, 200);
    assert.ok(Array.isArray(schedRes.json.data.sections));

    const studentToken = await loginAs('27220452');
    const eligibleRes = await apiRequest('/api/academic/eligible-courses', { token: studentToken });
    assert.equal(eligibleRes.status, 200);
    assert.equal(eligibleRes.headers.get('Cache-Control'), 'private, no-store');
    assert.equal(eligibleRes.json.data.condicionAcademica, 'REGULAR');

    const forbiddenAudit = await apiRequest('/api/admin/audit-logs', { token: studentToken });
    assert.equal(forbiddenAudit.status, 403);

    const adminToken = await loginAs('admin.oti');
    const auditLogsRes = await apiRequest('/api/admin/audit-logs', { token: adminToken });
    assert.equal(auditLogsRes.status, 200);
    assert.ok(Array.isArray(auditLogsRes.json.logs));
  } finally {
    cleanup();
  }
});

test('Integracion (CU-01, CU-07, CU-09): cookie HttpOnly revocable, gestion de periodos y auditoria paginada por cursor', async () => {
  const { apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    // CU-01: Login devuelve Set-Cookie HttpOnly y permite autenticarse por Cookie
    const loginRes = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { identifier: '27220452', password: 'Unsch2025!' },
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get('Set-Cookie') ?? '';
    assert.ok(setCookie.includes('unsch_session=') && setCookie.includes('HttpOnly'));
    const cookiePair = setCookie.split(';')[0]!;

    const meCookie = await apiRequest('/api/auth/me', { headers: { Cookie: cookiePair } });
    assert.equal(meCookie.status, 200);

    const logoutCookie = await apiRequest('/api/auth/logout', {
      method: 'POST',
      headers: { Cookie: cookiePair },
    });
    assert.equal(logoutCookie.status, 200);
    assert.ok((logoutCookie.headers.get('Set-Cookie') ?? '').includes('Max-Age=0'));

    const meRevoked = await apiRequest('/api/auth/me', { headers: { Cookie: cookiePair } });
    assert.equal(meRevoked.status, 401);

    // CU-07: Crear periodo en CONFIGURACION, activar, cerrar y rechazar transicion invalida
    const adminToken = await loginAs('admin.oti');
    const createP = await apiRequest('/api/admin/periods', {
      method: 'POST',
      token: adminToken,
      body: {
        codigo: '2026-I',
        nombre: 'Semestre Académico 2026-I',
        fechaInicio: '2026-03-15',
        fechaFin: '2026-07-30',
      },
    });
    assert.equal(createP.status, 201);
    assert.equal(createP.json.data.estado, 'CONFIGURACION');
    const newPeriodId = createP.json.data.periodId as number;

    const actP = await apiRequest(`/api/admin/periods/${newPeriodId}/status`, {
      method: 'PATCH',
      token: adminToken,
      body: { estado: 'ACTIVO' },
    });
    assert.equal(actP.status, 200);
    assert.equal(actP.json.data.nuevo, 'ACTIVO');

    const closeP = await apiRequest(`/api/admin/periods/${newPeriodId}/status`, {
      method: 'PATCH',
      token: adminToken,
      body: { estado: 'CERRADO' },
    });
    assert.equal(closeP.status, 200);

    const invalidTrans = await apiRequest(`/api/admin/periods/${newPeriodId}/status`, {
      method: 'PATCH',
      token: adminToken,
      body: { estado: 'ACTIVO' },
    });
    assert.equal(invalidTrans.status, 409);
    assert.equal(invalidTrans.json.code, 'TRANSICION_PERIODO_INVALIDA');

    // CU-09: Auditoria paginada por cursor y validacion de cursor invalido
    const page1 = await apiRequest('/api/admin/audit?limit=2', { token: adminToken });
    assert.equal(page1.status, 200);
    assert.equal(page1.json.logs.length, 2);
    assert.ok(typeof page1.json.nextCursor === 'number');

    const page2 = await apiRequest(`/api/admin/audit?limit=2&cursor=${page1.json.nextCursor}`, {
      token: adminToken,
    });
    assert.equal(page2.status, 200);
    assert.ok(page2.json.logs.length > 0);
    assert.ok(page2.json.logs[0].id < page1.json.nextCursor);

    const badCursor = await apiRequest('/api/admin/audit?cursor=abc', { token: adminToken });
    assert.equal(badCursor.status, 400);
    assert.equal(badCursor.json.code, 'CURSOR_INVALIDO');
  } finally {
    cleanup();
  }
});

test('Integracion (CU-03 5.B, CU-10, CU-11, CU-12, CU-13): turno Lima, estado, borrador optimista, alternativas y conciliacion', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const token = await loginAs('27220452');

    // CU-10: Consultar turno en hora peruana America/Lima
    const turnRes = await apiRequest('/api/academic/my-turn', { token });
    assert.equal(turnRes.status, 200);
    assert.equal(turnRes.json.turn.zonaHoraria, 'America/Lima');
    assert.equal(turnRes.json.turn.estadoTurno, 'ABIERTO');

    // CU-11: Consultar estado antes de confirmar -> SIN_MATRICULA
    const statusBefore = await apiRequest('/api/enrollments/status', { token });
    assert.equal(statusBefore.status, 200);
    assert.equal(statusBefore.json.status.estado, 'SIN_MATRICULA');

    // CU-12: Guardar y recuperar borrador con control de version optimista
    const save1 = await apiRequest('/api/enrollments/draft', {
      method: 'PUT',
      token,
      body: { seccionIds: [2, 4], expectedVersion: 0 },
    });
    assert.equal(save1.status, 200);
    assert.equal(save1.json.draft.version, 1);

    const staleSave = await apiRequest('/api/enrollments/draft', {
      method: 'PUT',
      token,
      body: { seccionIds: [4], expectedVersion: 0 },
    });
    assert.equal(staleSave.status, 409);
    assert.equal(staleSave.json.code, 'VERSION_OBSOLETA');

    const getDraft = await apiRequest('/api/enrollments/draft', { token });
    assert.equal(getDraft.status, 200);
    assert.deepEqual(getDraft.json.draft.seccionIds, [2, 4]);
    assert.equal(getDraft.json.draft.version, 1);

    // CU-13: Buscar alternativas compatibles para IS-489 cuando Sec B (id 3) esta agotada
    // Sec A (id 2) tiene vacantes y no se cruza con IS-483 A (id 4)
    const courseId = await adapter.prepare("SELECT id FROM cursos WHERE codigo = 'IS-489'").first<number>('id');
    const altRes = await apiRequest(`/api/offerings/alternatives?cursoId=${courseId}&selectedSeccionIds=4,3`, {
      token,
    });
    assert.equal(altRes.status, 200);
    assert.ok(altRes.json.data.alternatives.some((s: { id: number }) => s.id === 2));

    // CU-03 5.B: Conciliacion administrativa de orden de pago
    const orderRes = await apiRequest('/api/payments/orders', { method: 'POST', token });
    assert.equal(orderRes.status, 201);
    const adminToken = await loginAs('admin.oti');
    const reconRes = await apiRequest(
      `/api/admin/payments/orders/${orderRes.json.order.orderNumber}/reconcile`,
      { method: 'POST', token: adminToken },
    );
    assert.equal(reconRes.status, 200);
    assert.equal(reconRes.json.order.orderNumber, orderRes.json.order.orderNumber);
  } finally {
    cleanup();
  }
});

test('Integracion: Plan 2018-R corregido de Ingenieria de Sistemas (areas, no exonerables, creditos requisito y prerrequisitos)', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const adminToken = await loginAs('admin.oti');
    const episRes = await apiRequest('/api/admin/overview?facultadId=1&escuelaId=1&planId=1', {
      token: adminToken,
    });
    assert.equal(episRes.status, 200);
    const cursos = episRes.json.data.cursos as Array<{
      codigo: string;
      nombre: string;
      ciclo: number;
      creditos: number;
      serie: number;
      tipo: string;
      areaCurricular: string;
      esNoExonerable: boolean;
      creditosRequisito: number;
    }>;

    const markdown = readFileSync(new URL('../../plan_estudios_ingenieria_sistemas_unsch_2018r.md', import.meta.url), 'utf8');
    const rows = markdown.split(/^## Resumen de Créditos/m)[0]!.split(/\r?\n/);
    const expected = [];
    const expectedPrerequisites = [];
    let ciclo = 0;
    for (const row of rows) {
      if (/^### Serie \d+/.test(row)) ciclo++;
      if (!row.startsWith('| **')) continue;
      const [, code, name, credits, type, area, prereq] = row.split('|').map((value) => value.trim());
      const codigo = code!.replaceAll('**', '');
      expected.push({
        codigo,
        nombre: name,
        creditos: Number(credits),
        ciclo,
        serie: Math.ceil(ciclo / 2) * 100,
        tipo: type!.startsWith('Electivo') ? 'ELECTIVO' : 'OBLIGATORIO',
        areaCurricular: area,
        esNoExonerable: type!.includes('No exonerable'),
        creditosRequisito: Number(prereq!.match(/>= (\d+)/)?.[1] ?? 0),
      });
      for (const match of prereq!.matchAll(/\b[A-Z]{2,4}-\d{3}\b/g)) {
        expectedPrerequisites.push(codigo + ' -> ' + match[0]);
      }
    }
    const normalize = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    assert.equal(expected.length, 62);
    assert.equal(new Set(cursos.map((course) => normalize(course.nombre))).size, 62);
    const actual = cursos.map(({ codigo, nombre, creditos, ciclo, serie, tipo, areaCurricular, esNoExonerable, creditosRequisito }) =>
      ({ codigo, nombre, creditos, ciclo, serie, tipo, areaCurricular, esNoExonerable, creditosRequisito }));
    assert.deepEqual(actual.sort((a, b) => a.codigo.localeCompare(b.codigo)),
      expected.sort((a, b) => a.codigo.localeCompare(b.codigo)));
    const links = await adapter.prepare(
      `SELECT c.codigo || ' -> ' || prereq.codigo AS link FROM prerrequisitos pr
       JOIN plan_cursos pc ON pc.id = pr.plan_curso_id
       JOIN cursos c ON c.id = pc.curso_id
       JOIN cursos prereq ON prereq.id = pr.curso_requisito_id
       WHERE pc.plan_id = 1 ORDER BY link`,
    ).all<{ link: string }>();
    assert.deepEqual(links.results.map(({ link }) => link).sort(), expectedPrerequisites.sort());

    // Verificar cursos clave del Plan 2018-R (plan_estudios_ingenieria_sistemas_unsch_2018r.md)
    const is181 = cursos.find((c) => c.codigo === 'IS-181');
    assert.equal(is181?.nombre, 'Fundamentos de sistemas de información');
    assert.equal(is181?.creditos, 3);
    assert.equal(is181?.areaCurricular, 'Estudios específicos');

    const is488 = cursos.find((c) => c.codigo === 'IS-488');
    assert.equal(is488?.nombre, 'Arquitectura de software');
    assert.equal(is488?.creditos, 4);
    assert.equal(is488?.serie, 400);

    const is589 = cursos.find((c) => c.codigo === 'IS-589');
    assert.equal(is589?.nombre, 'Prácticas preprofesionales');
    assert.equal(is589?.esNoExonerable, true);
    assert.equal(is589?.creditosRequisito, 160);

    const is480 = cursos.find((c) => c.codigo === 'IS-480');
    assert.equal(is480?.nombre, 'Servicio social universitario');
    assert.equal(is480?.esNoExonerable, true);

    const electivos = ['IS-882', 'IS-884', 'IS-883', 'IS-885', 'IS-886', 'IS-888'];
    for (const code of electivos) {
      const el = cursos.find((c) => c.codigo === code);
      assert.ok(el, `Debe existir electivo oficial ${code}`);
      assert.equal(el.tipo, 'ELECTIVO');
      assert.equal(el.creditos, 3);
      assert.equal(el.creditosRequisito, 126);
    }

    // Verificar creditos de grado actualizados en planes_estudio (217 para EPIS 2018-R)
    const planRow = await adapter
      .prepare('SELECT creditos_grado, creditos_ingles, eventos_academicos_min FROM planes_estudio WHERE id = 1')
      .first<{ creditos_grado: number; creditos_ingles: number; eventos_academicos_min: number }>();
    assert.equal(planRow?.creditos_grado, 217);
    assert.equal(planRow?.creditos_ingles, 6);
    assert.equal(planRow?.eventos_academicos_min, 5);

    // Verificar prerrequisito real IS-488 -> IS-388 en tabla prerrequisitos
    const prereqRow = await adapter
      .prepare(
        `SELECT cr.codigo AS req_codigo
         FROM prerrequisitos pr
         JOIN plan_cursos pc ON pc.id = pr.plan_curso_id
         JOIN cursos c ON c.id = pc.curso_id
         JOIN cursos cr ON cr.id = pr.curso_requisito_id
         WHERE pc.plan_id = 1 AND c.codigo = 'IS-488'`,
      )
      .first<{ req_codigo: string }>();
    assert.equal(prereqRow?.req_codigo, 'IS-388');
  } finally {
    cleanup();
  }
});

test('Integracion (RF-05, RF-16, RF-20, RF-22, CA-08, CA-09, RNF-05, RNF-10): ventanas America/Lima, ficha siempre visible, politica versionada y cabeceras Cloudflare', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    // 1. Verificar cabeceras Cloudflare/Observabilidad (RNF-05, RNF-10) y Cookie Secure bajo HTTPS
    const httpsLogin = await apiRequest('/api/auth/login', {
      method: 'POST',
      headers: { 'X-Forwarded-Proto': 'https', 'X-Request-Id': 'req-trace-cf-001' },
      body: { identifier: '27220452', password: 'Unsch2025!' },
    });
    assert.equal(httpsLogin.status, 200);
    assert.equal(httpsLogin.headers.get('X-Request-Id'), 'req-trace-cf-001');
    assert.ok((httpsLogin.headers.get('Server-Timing') ?? '').startsWith('app;dur='));
    assert.equal(httpsLogin.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.ok((httpsLogin.headers.get('Set-Cookie') ?? '').includes('Secure'));

    const pubRes = await apiRequest('/api/public/structure');
    assert.match(pubRes.headers.get('Cache-Control') ?? '', /^public, max-age=0, s-maxage=(?:[0-9]|[12][0-9]|30)$/);

    const studentToken = httpsLogin.json.token as string;
    const adminToken = await loginAs('admin.oti');

    // 2. RF-05: /api/academic/eligible-courses excluye inelegibles (IS-489 id 2 exige nota superior en IS-388) y expone motivoBloqueo
    const prerequisite = await adapter.prepare(`SELECT pr.id FROM prerrequisitos pr
      JOIN plan_cursos pc ON pc.id = pr.plan_curso_id JOIN cursos c ON c.id = pc.curso_id
      WHERE pc.plan_id = 1 AND c.codigo = 'IS-489'`).first<number>('id');
    assert.ok(prerequisite);
    await adapter.prepare('UPDATE prerrequisitos SET nota_minima = 15 WHERE id = ?').bind(prerequisite).run();
    const eligRes = await apiRequest('/api/academic/eligible-courses', { token: studentToken });
    assert.equal(eligRes.status, 200);
    const eligibleIds = (eligRes.json.data.sections as Array<{ id: number }>).map((s) => s.id);
    const ineligibleList = eligRes.json.data.ineligibleSections as Array<{
      id: number;
      motivoBloqueo: string;
    }>;
    assert.ok(!eligibleIds.includes(2), 'IS-489 no debe figurar en sections elegibles');
    const blockedIs489 = ineligibleList.find((s) => s.id === 2);
    assert.ok(blockedIs489?.motivoBloqueo.includes('IS-388'));

    await adapter.prepare('UPDATE prerrequisitos SET nota_minima = 11 WHERE id = ?').bind(prerequisite).run();

    // 3. RF-20 / CA-03: Publicar politica versionada con tope 6 cr. para REGULAR -> 7 cr. da 422 EXCESO_CREDITOS
    const pol1 = await apiRequest('/api/admin/policies', {
      method: 'POST',
      token: adminToken,
      body: { condicionAcademica: 'REGULAR', maxCreditos: 6 },
    });
    assert.equal(pol1.status, 201);
    assert.equal(pol1.json.policy.version, 1);

    const excessRes = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token: studentToken,
      body: { seccionIds: [4, 2], idempotencyKey: 'key-pol-excess-001' }, // 4 + 3 = 7 cr > 6
    });
    assert.equal(excessRes.status, 422);
    assert.equal(excessRes.json.code, 'EXCESO_CREDITOS');

    // Subir politica a version 2 (22 cr.) y confirmar -> guarda politica_version = 2
    const pol2 = await apiRequest('/api/admin/policies', {
      method: 'POST',
      token: adminToken,
      body: { condicionAcademica: 'REGULAR', maxCreditos: 22 },
    });
    assert.equal(pol2.status, 201);
    assert.equal(pol2.json.policy.version, 2);

    const okConfirm = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token: studentToken,
      body: { seccionIds: [4, 2], idempotencyKey: 'key-ca09-confirm-001' },
    });
    assert.equal(okConfirm.status, 201);
    const matRow = await adapter
      .prepare('SELECT politica_version FROM matriculas WHERE estudiante_id = 1 LIMIT 1')
      .first<{ politica_version: number }>();
    assert.equal(matRow?.politica_version, 2);

    // 4. RF-16 / RF-22 / CA-08 / CA-09: Cerrar ventana en America/Lima
    const closeWin = await apiRequest('/api/admin/windows', {
      method: 'PUT',
      token: adminToken,
      body: {
        condicionAcademica: 'REGULAR',
        cohorte: 'REGULAR',
        inicioIso: '2025-03-19T08:00:00-05:00',
        cierreIso: '2025-03-19T10:00:00-05:00',
        habilitadaOti: true,
      },
    });
    assert.equal(closeWin.status, 200);

    // Con ventana cerrada: ficha (/api/auth/me) sigue visible (RF-22), pero oferta queda vacia (RF-04, RF-16)
    const meClosed = await apiRequest('/api/auth/me', { token: studentToken });
    assert.equal(meClosed.status, 200);
    assert.equal(meClosed.json.profile.codigoEstudiante, '27220452');
    assert.equal(meClosed.json.turn.estadoTurno, 'CERRADO');

    const offClosed = await apiRequest('/api/offerings', { token: studentToken });
    assert.equal(offClosed.status, 200);
    assert.equal(offClosed.json.data.turnBlocked, true);
    assert.equal(offClosed.json.data.sections.length, 0);

    // Reintento idempotente con misma clave tras el cierre sigue devolviendo 200 (RF-10, CA-09)
    const replayAfterClose = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token: studentToken,
      body: { seccionIds: [4, 2], idempotencyKey: 'key-ca09-confirm-001' },
    });
    assert.equal(replayAfterClose.status, 200);
    assert.equal(replayAfterClose.json.idempotentReplay, true);

    // Intento NUEVO de otro estudiante REGULAR con ventana cerrada se rechaza con 409 VENTANA_CERRADA (CA-09)
    const otherToken = await loginAs('est.carga01');
    const newAttemptClosed = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token: otherToken,
      body: { seccionIds: [1], idempotencyKey: 'key-ca09-new-closed-001' },
    });
    assert.equal(newAttemptClosed.status, 409);
    assert.equal(newAttemptClosed.json.code, 'VENTANA_CERRADA');

    // Consulta de estado (CU-11 / CA-08) sigue mostrando CONFIRMADA tras cierre
    const statusAfterClose = await apiRequest('/api/enrollments/status', { token: studentToken });
    assert.equal(statusAfterClose.status, 200);
    assert.equal(statusAfterClose.json.status.estado, 'CONFIRMADA');
    assert.equal(statusAfterClose.json.status.constanciaDisponible, true);
  } finally {
    cleanup();
  }
});

test('Integracion (CA-11 a CA-14 / RN-10 a RN-12): preparacion A/B idempotente, composicion 6 cursos ingresante / max 2 electivos y publicacion atomica con rollback', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    await adapter.exec(`DELETE FROM bloques_oferta WHERE escuela_id = 1;
      UPDATE perfil_academico_periodo SET serie = 300, ciclo = 5 WHERE estudiante_id = 1 AND periodo_id = 2;
      INSERT INTO periodos_academicos (id, codigo, nombre, fecha_inicio, fecha_fin, estado, fase)
        VALUES (3, '2026-2', 'Semestre de prueba par', '2026-08-01', '2026-12-30', 'CONFIGURACION', 'Preparación');`);
    const adminToken = await loginAs('admin.oti');
    const studentToken = await loginAs('27220452');

    // CA-17: Estudiante no puede preparar ni publicar bloques -> 403
    const forbPrep = await apiRequest('/api/admin/offer-blocks/prepare', {
      method: 'POST',
      token: studentToken,
      body: { escuelaId: 1, planId: 1, series: [200] },
    });
    assert.equal(forbPrep.status, 403);

    // CA-13: Rechazar serie superior con 3 electivos (RN-11 max 2 electivos por serie y malla)
    const threeElectives = await apiRequest('/api/admin/offer-blocks/prepare', {
      method: 'POST',
      token: adminToken,
      body: {
        escuelaId: 1,
        planId: 1,
        series: [500],
        electivosPorSerie: { 500: [101, 102, 103] },
      },
    });
    assert.equal(threeElectives.status, 422);
    assert.equal(threeElectives.json.code, 'EXCESO_ELECTIVOS');

    // CA-13: Cohorte ingresante en semestre PAR sin publicacion expresa se rechaza
    const ingParBlocked = await apiRequest('/api/admin/offer-blocks/prepare', {
      method: 'POST',
      token: adminToken,
      body: {
        escuelaId: 1,
        planId: 1,
        series: [100],
        cohorte: 'INGRESANTE',
        paridadSemestre: 'PAR',
        periodoId: 3,
      },
    });
    assert.equal(ingParBlocked.status, 422);
    assert.equal(ingParBlocked.json.code, 'INGRESANTE_SEMESTRE_PAR_REQUIERE_PUBLICACION_EXPRESA');

    // CA-13: Cohorte ingresante en semestre IMPAR prepara exactamente 6 cursos obligatorios de ciclo I (12 secciones A y B)
    const ingOk = await apiRequest('/api/admin/offer-blocks/prepare', {
      method: 'POST',
      token: adminToken,
      body: {
        escuelaId: 1,
        planId: 1,
        series: [100],
        cohorte: 'INGRESANTE',
        paridadSemestre: 'IMPAR',
        capacidadInicialA: 30,
        capacidadInicialB: 30,
      },
    });
    assert.equal(ingOk.status, 201);
    assert.equal(ingOk.json.data.cursosPreparados, 6);
    assert.equal(ingOk.json.data.seccionesAseguradas, 12);

    // CA-14: Preparar series 200 y 300 de EPIS dos veces -> idempotente, sin duplicar grupos A y B
    const prep1 = await apiRequest('/api/admin/offer-blocks/prepare', {
      method: 'POST',
      token: adminToken,
      body: { escuelaId: 1, planId: 1, series: [200, 300], cohorte: 'REGULAR' },
    });
    assert.equal(prep1.status, 201);
    const countBeforeRepeat = await adapter
      .prepare('SELECT COUNT(*) AS total FROM secciones WHERE escuela_id = 1 AND periodo_id = 2')
      .first<{ total: number }>();

    const prep2 = await apiRequest('/api/admin/offer-blocks/prepare', {
      method: 'POST',
      token: adminToken,
      body: { escuelaId: 1, planId: 1, series: [200, 300], cohorte: 'REGULAR' },
    });
    assert.equal(prep2.status, 201);
    const countAfterRepeat = await adapter
      .prepare('SELECT COUNT(*) AS total FROM secciones WHERE escuela_id = 1 AND periodo_id = 2')
      .first<{ total: number }>();
    assert.equal(countAfterRepeat?.total, countBeforeRepeat?.total, 'Repetir preparacion no debe duplicar A/B');

    // CA-11: Mientras los bloques estan en PREPARACION (no publicados), el alumno regular ve oferta vacia y su ficha visible
    const offBeforePub = await apiRequest('/api/offerings', { token: studentToken });
    assert.equal(offBeforePub.status, 200);
    assert.equal(offBeforePub.json.data.turnBlocked, true);
    assert.equal(offBeforePub.json.data.sections.length, 0);

    // CA-12: Fallo en una sentencia durante la publicacion revierte todo el bloque y no registra auditoria de exito
    await adapter.exec(`CREATE TRIGGER forzar_error_publicacion BEFORE UPDATE OF estado ON bloques_oferta
      WHEN NEW.estado = 'PUBLICADO' AND NEW.serie = 300
      BEGIN SELECT RAISE(ABORT, 'Prueba de rollback'); END;`);
    const failPub = await apiRequest('/api/admin/offer-blocks/publish', {
      method: 'POST',
      token: adminToken,
      body: { escuelaId: 1, planId: 1, series: [200, 300], cohorte: 'REGULAR' },
    });
    assert.equal(failPub.status, 500);

    const stillPrep = await adapter
      .prepare("SELECT COUNT(*) AS total FROM bloques_oferta WHERE escuela_id = 1 AND estado = 'PUBLICADO'")
      .first<{ total: number }>();
    assert.equal(stillPrep?.total, 0, 'Tras rollback ninguna serie debe quedar publicada');

    const noSuccessAudit = await adapter
      .prepare("SELECT COUNT(*) AS total FROM auditoria WHERE accion = 'PUBLICAR_BLOQUE_OFERTA' AND resultado = 'EXITO'")
      .first<{ total: number }>();
    assert.equal(noSuccessAudit?.total, 0, 'Tras rollback no debe quedar evento de exito');

    await adapter.exec('DROP TRIGGER forzar_error_publicacion');

    // CA-11: Publicacion exitosa conjunta de series 200 y 300 en una sola operacion
    const pubOk = await apiRequest('/api/admin/offer-blocks/publish', {
      method: 'POST',
      token: adminToken,
      body: { escuelaId: 1, planId: 1, series: [200, 300], cohorte: 'REGULAR' },
    });
    assert.equal(pubOk.status, 200);
    assert.deepEqual(pubOk.json.data.seriesPublicadas, [200, 300]);

    const offAfterPub = await apiRequest('/api/offerings', { token: studentToken });
    assert.equal(offAfterPub.status, 200);
    assert.equal(offAfterPub.json.data.turnBlocked, false);
    assert.ok(offAfterPub.json.data.sections.length > 0);
    assert.ok(
      offAfterPub.json.data.sections.every((s: { serie: number; paridadSemestre: string }) =>
        (s.serie === 200 || s.serie === 300) && s.paridadSemestre === 'IMPAR',
      ),
      'Solo deben aparecer cursos de series publicadas (200 y 300) y paridad IMPAR',
    );
  } finally {
    cleanup();
  }
});

test('Integracion (CA-15, CA-16, CA-17 / RN-13, RN-14): ampliacion manual 30->35 con motivo, grupo B intacto, idempotencia, concurrencia y 403', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext({ even: true });
  try {
    const adminToken = await loginAs('admin.oti');
    const studentToken = await loginAs('27220452');

    // Preparar seccion 12 (IS-480 K) con capacidad 30 y ocupacion 30 (llena) y verificar otra seccion independiente (id 1)
    await adapter
      .prepare('UPDATE secciones SET capacidad_maxima = 30, vacantes_ocupadas = 30 WHERE id = 12')
      .run();
    const otherSecBefore = await adapter
      .prepare('SELECT capacidad_maxima, vacantes_ocupadas FROM secciones WHERE id = 1')
      .first<{ capacidad_maxima: number; vacantes_ocupadas: number }>();

    // CA-17: Estudiante intenta ampliar -> 403
    const forbExp = await apiRequest('/api/admin/sections/12/expand', {
      method: 'POST',
      token: studentToken,
      body: { incremento: 5, motivo: 'Intento no autorizado' },
    });
    assert.equal(forbExp.status, 403);

    // CA-17: Incremento no positivo o sin motivo -> 400
    const badInc = await apiRequest('/api/admin/sections/12/expand', {
      method: 'POST',
      token: adminToken,
      body: { incremento: 0, motivo: 'Incremento cero invalido' },
    });
    assert.equal(badInc.status, 400);
    assert.equal(badInc.json.code, 'INCREMENTO_INVALIDO');

    const badReason = await apiRequest('/api/admin/sections/12/expand', {
      method: 'POST',
      token: adminToken,
      body: { incremento: 5, motivo: '' },
    });
    assert.equal(badReason.status, 400);
    assert.equal(badReason.json.code, 'MOTIVO_REQUERIDO');

    // CA-17: Reducir capacidad por debajo de ocupacion (25 < 30) se rechaza
    const reduceFail = await apiRequest('/api/admin/sections/12/capacity', {
      method: 'PATCH',
      token: adminToken,
      body: { capacidadMaxima: 25 },
    });
    assert.ok(reduceFail.status === 400 || reduceFail.status === 409);
    assert.equal(reduceFail.json.code, 'CAPACIDAD_MENOR_OCUPADAS');

    // CA-15: Ampliar de 30 a 35 (+5) con motivo y expectedCapacidad=30
    const expand1 = await apiRequest('/api/admin/sections/12/expand', {
      method: 'POST',
      token: adminToken,
      body: {
        incremento: 5,
        motivo: 'Alta demanda en serie 400 EPIS',
        expectedCapacidad: 30,
        idempotencyKey: 'expand-sec12-ca15-001',
      },
    });
    assert.equal(expand1.status, 200);
    assert.equal(expand1.json.data.capacidadAnterior, 30);
    assert.equal(expand1.json.data.capacidadMaxima, 35);
    assert.equal(expand1.json.data.vacantesOcupadas, 30);
    assert.equal(expand1.json.data.vacantesDisponibles, 5);

    // Verificar que otra seccion (id 1) quedo intacta
    const otherSecAfter = await adapter
      .prepare('SELECT capacidad_maxima, vacantes_ocupadas FROM secciones WHERE id = 1')
      .first<{ capacidad_maxima: number; vacantes_ocupadas: number }>();
    assert.deepEqual(otherSecAfter, otherSecBefore);

    // Verificar auditoria con motivo, capacidad anterior y nueva (CA-15 / RN-14)
    const auditRow = await adapter
      .prepare("SELECT detalle_json FROM auditoria WHERE accion = 'AMPLIAR_CAPACIDAD' AND entidad_id = '12' ORDER BY id DESC LIMIT 1")
      .first<{ detalle_json: string }>();
    assert.ok(auditRow?.detalle_json.includes('Alta demanda en serie 400 EPIS'));
    assert.ok(auditRow?.detalle_json.includes('"anterior":30'));
    assert.ok(auditRow?.detalle_json.includes('"nueva":35'));

    // CA-16: Reenvio idempotente con misma clave recupera el ajuste sin incrementar otra vez
    const expandReplay = await apiRequest('/api/admin/sections/12/expand', {
      method: 'POST',
      token: adminToken,
      body: {
        incremento: 5,
        motivo: 'Alta demanda en serie 400 EPIS',
        expectedCapacidad: 30,
        idempotencyKey: 'expand-sec12-ca15-001',
      },
    });
    assert.equal(expandReplay.status, 200);
    assert.equal(expandReplay.json.data.idempotentReplay, true);
    assert.equal(expandReplay.json.data.capacidadMaxima, 35);

    // CA-16: Otro envio con expectedCapacidad obsoleto (30) y sin misma clave se rechaza con 409 CAPACIDAD_DESACTUALIZADA
    const staleExpand = await apiRequest('/api/admin/sections/12/expand', {
      method: 'POST',
      token: adminToken,
      body: {
        incremento: 5,
        motivo: 'Segundo intento obsoleto',
        expectedCapacidad: 30,
      },
    });
    assert.equal(staleExpand.status, 409);
    assert.equal(staleExpand.json.code, 'CAPACIDAD_DESACTUALIZADA');

    // CA-16: 10 estudiantes compitiendo por las 5 plazas nuevas -> exactamente 5 exito (201), 5 rechazo (409), ocupacion = 35
    const tokens: string[] = [];
    for (let i = 1; i <= 10; i++) {
      tokens.push(await loginAs(`est.carga${String(i).padStart(2, '0')}`));
    }
    const raceRes = await Promise.all(
      tokens.map((token, idx) =>
        apiRequest('/api/enrollments/confirm', {
          method: 'POST',
          token,
          body: { seccionIds: [12], idempotencyKey: `ca16-post-expand-${idx + 1}` },
        }),
      ),
    );
    assert.equal(raceRes.filter((r) => r.status === 201).length, 5);
    assert.equal(raceRes.filter((r) => r.status === 409 && r.json.code === 'VACANTES_AGOTADAS').length, 5);

    const finalSec = await adapter
      .prepare('SELECT capacidad_maxima, vacantes_ocupadas FROM secciones WHERE id = 12')
      .first<{ capacidad_maxima: number; vacantes_ocupadas: number }>();
    assert.equal(finalSec?.capacidad_maxima, 35);
    assert.equal(finalSec?.vacantes_ocupadas, 35);
  } finally {
    cleanup();
  }
});

test('Integracion (CA-18, CA-19, CA-20 / RF-22, RF-23, RF-24): codigo 8 digitos con ceros, prefijo 11 compartido, prefijo 25 ausente y progresion por periodo', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    // Catalogo oficial de prefijos UNSCH (codigo_escuelas.md)
    const codesRes = await apiRequest('/api/public/school-codes');
    assert.equal(codesRes.status, 200);
    const catalog = codesRes.json.data as Array<{ prefijo: string; escuelaCodigo: string; programaId: number | null }>;
    assert.ok(catalog.some((c) => c.prefijo === '01' && c.escuelaCodigo === 'EPAG'));
    assert.ok(catalog.some((c) => c.prefijo === '07' && c.escuelaCodigo === 'EPAE'));
    assert.ok(catalog.some((c) => c.prefijo === '27' && c.escuelaCodigo === 'EPIS'));
    assert.equal(catalog.filter((c) => c.prefijo === '11').length, 2, 'Prefijo 11 debe mapear Arqueologia e Historia');
    assert.equal(catalog.filter((c) => c.prefijo === '25').length, 0, 'Prefijo 25 queda sin asignar');

    // CA-18: conservar ceros iniciales en Agronomia (01220001) y Administracion (07230315)
    const agrToken = await loginAs('01220001');
    const meAgr = await apiRequest('/api/auth/me', { token: agrToken });
    assert.equal(meAgr.status, 200);
    assert.equal(meAgr.json.profile.codigoEstudiante, '01220001');
    assert.equal(meAgr.json.profile.escuelaCodigo, 'EPAG');
    assert.equal(meAgr.json.profile.escuelaCodigoNumerico, '01');
    assert.equal(meAgr.json.profile.perfilCompleto, true);

    const admToken = await loginAs('07230315');
    const meAdm = await apiRequest('/api/auth/me', { token: admToken });
    assert.equal(meAdm.status, 200);
    assert.equal(meAdm.json.profile.codigoEstudiante, '07230315');
    assert.equal(meAdm.json.profile.escuelaCodigoNumerico, '07');

    // CA-18: validar formato invalido y duplicado en /api/academic/student-code/validate
    const adminToken = await loginAs('admin.oti');
    const invalidCode = await apiRequest('/api/academic/student-code/validate?code=1220001', { token: adminToken });
    assert.equal(invalidCode.status, 422);
    assert.equal(invalidCode.json.error.code, 'CODIGO_ESTUDIANTE_INVALIDO');

    const dupCode = await apiRequest('/api/academic/student-code/validate?code=27220452', { token: adminToken });
    assert.equal(dupCode.status, 409);
    assert.equal(dupCode.json.error.code, 'CODIGO_DUPLICADO');

    const validNewLeadingZero = await apiRequest('/api/academic/student-code/validate?code=01220099', { token: adminToken });
    assert.equal(validNewLeadingZero.status, 200);
    assert.equal(validNewLeadingZero.json.data.parsed.raw, '01220099');
    assert.equal(validNewLeadingZero.json.data.parsed.prefijoEscuela, '01');

    // CA-19: prefijo compartido 11 resuelto con afiliacion confirmada vs incidencia sin afiliacion; prefijo 25 ausente
    const arqToken = await loginAs('11220001');
    const meArq = await apiRequest('/api/auth/me', { token: arqToken });
    assert.equal(meArq.status, 200);
    assert.equal(meArq.json.profile.codigoEstudiante, '11220001');
    assert.equal(meArq.json.profile.programaId, 24);
    assert.equal(meArq.json.profile.perfilCompleto, true);

    const p11MissingAff = await apiRequest('/api/academic/student-code/validate?code=11220099', { token: adminToken });
    assert.equal(p11MissingAff.status, 422);
    assert.equal(p11MissingAff.json.error.code, 'AFILIACION_REQUERIDA');

    const p11Historia = await apiRequest('/api/academic/student-code/validate?code=11220099&programaId=32', { token: adminToken });
    assert.equal(p11Historia.status, 200);
    assert.equal(p11Historia.json.data.afiliacion.programaId, 32);

    const p25Unassigned = await apiRequest('/api/academic/student-code/validate?code=25220001', { token: adminToken });
    assert.equal(p25Unassigned.status, 422);
    assert.equal(p25Unassigned.json.error.code, 'PREFIJO_NO_ASIGNADO');

    // CA-20: dos alumnos de Ingenieria de Sistemas (27) ingreso 2022 con ciclos distintos segun perfil_academico_periodo
    const estAToken = await loginAs('27220452');
    const estBToken = await loginAs('27220890');
    const meA = await apiRequest('/api/auth/me', { token: estAToken });
    const meB = await apiRequest('/api/auth/me', { token: estBToken });

    assert.equal(meA.json.profile.anioIngreso, 2022);
    assert.equal(meB.json.profile.anioIngreso, 2022);
    assert.equal(meA.json.profile.serieActual, 400);
    assert.equal(meA.json.profile.cicloActual, 7);
    assert.equal(meB.json.profile.serieActual, 300);
    assert.equal(meB.json.profile.cicloActual, 6);

    // Actualizar progresion del periodo a Serie 400 / Ciclo 8 (escenario 6.4 del informe) y comprobar reflejo inmediato
    await adapter.exec("UPDATE periodos_academicos SET codigo = '2026-2' WHERE id = 2");
    await adapter
      .prepare('UPDATE perfil_academico_periodo SET serie = 400, ciclo = 8 WHERE estudiante_id = 1 AND periodo_id = 2')
      .run();
    const meACiclo8 = await apiRequest('/api/auth/me', { token: estAToken });
    assert.equal(meACiclo8.json.profile.periodoCodigo, '2026-2');
    assert.equal(meACiclo8.json.profile.serieActual, 400);
    assert.equal(meACiclo8.json.profile.cicloActual, 8);
  } finally {
    cleanup();
  }
});

test('Integracion (CA-21, CA-22, CA-23 / RF-05, RN-02, RN-18, RN-19): Kardex definitivo vs provisional, bloqueo sin consumir cupos y perfil incompleto con recuperacion previa', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const tokenA = await loginAs('27220452');
    const tokenB = await loginAs('27220890');

    // CA-21: 27220452 tiene IS-382 desaprobado (09 en 2023-II) + aprobado definitivo (14 en 2024-I) -> IS-483 habilitado
    // y tiene IS-485 con nota 13 PROVISIONAL (sin cierre en 2024-II) -> IS-486 sigue bloqueado
    const eligRes = await apiRequest('/api/academic/eligible-courses', { token: tokenA });
    assert.equal(eligRes.status, 200);
    const eligibleSecIds = (eligRes.json.data.sections as Array<{ id: number }>).map((s) => s.id);
    assert.ok(eligibleSecIds.includes(4), 'IS-483 (sec 4) debe habilitarse tras aprobacion definitiva posterior de IS-382');
    assert.ok(!eligibleSecIds.includes(8), 'IS-486 (sec 8) no debe habilitarse con IS-485 en estado PROVISIONAL');
    await adapter.exec(`UPDATE periodos_academicos SET codigo = '2026-2' WHERE id = 2;
      UPDATE bloques_oferta SET paridad_semestre = 'PAR' WHERE periodo_id = 2;`);
    const evenOffer = await apiRequest('/api/academic/eligible-courses', { token: tokenA });
    assert.ok(evenOffer.json.data.ineligibleSections.some((section: { id: number }) => section.id === 8));
    assert.ok(evenOffer.json.data.sections.every((section: { paridadSemestre: string }) => section.paridadSemestre === 'PAR'));

    // CA-22: intentar confirmar IS-486 (sec 8) se rechaza con 422 PRERREQUISITO_PENDIENTE sin consumir cupos
    const sec8Before = await adapter
      .prepare('SELECT vacantes_ocupadas FROM secciones WHERE id = 8')
      .first<{ vacantes_ocupadas: number }>();
    const blockedConfirm = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token: tokenA,
      body: { seccionIds: [8], idempotencyKey: 'key-ca22-blocked-001' },
    });
    assert.equal(blockedConfirm.status, 422);
    assert.equal(blockedConfirm.json.code, 'PRERREQUISITO_PENDIENTE');
    const sec8After = await adapter
      .prepare('SELECT vacantes_ocupadas FROM secciones WHERE id = 8')
      .first<{ vacantes_ocupadas: number }>();
    assert.equal(sec8After?.vacantes_ocupadas, sec8Before?.vacantes_ocupadas, 'Rechazo no debe consumir cupos');

    await adapter.exec(`UPDATE periodos_academicos SET codigo = '2025-I' WHERE id = 2;
      UPDATE bloques_oferta SET paridad_semestre = 'IMPAR' WHERE periodo_id = 2;`);

    // CA-23 paso 1: confirmar matricula valida para 27220452 antes de marcar su perfil como incompleto
    const okConfirm = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token: tokenA,
      body: { seccionIds: [2, 4], idempotencyKey: 'key-ca23-recovery-001' },
    });
    assert.equal(okConfirm.status, 201);
    const originalVerification = okConfirm.json.receipt.codigoVerificacion;

    // CA-23 paso 2: dejar incompleto el perfil de 27220452 (sin progresion del periodo) y de 27220890 (sin afiliación confirmada)
    await adapter
      .prepare('DELETE FROM perfil_academico_periodo WHERE estudiante_id = 1 AND periodo_id = 2')
      .run();
    await adapter
      .prepare('UPDATE estudiantes SET afiliacion_confirmada = 0 WHERE id = 3')
      .run();

    // Verificar aviso en ficha y bloqueo de oferta / nuevas operaciones para 27220890
    const meIncB = await apiRequest('/api/auth/me', { token: tokenB });
    assert.equal(meIncB.status, 200);
    assert.equal(meIncB.json.profile.perfilCompleto, false);
    assert.ok(meIncB.json.profile.perfilIncidencias.length > 0);

    const offIncB = await apiRequest('/api/offerings', { token: tokenB });
    assert.equal(offIncB.status, 200);
    assert.equal(offIncB.json.data.profileIncomplete, true);
    assert.equal(offIncB.json.data.sections.length, 0);

    const valIncB = await apiRequest('/api/enrollments/validate', {
      method: 'POST',
      token: tokenB,
      body: { seccionIds: [1] },
    });
    assert.equal(valIncB.status, 422);
    assert.equal(valIncB.json.code, 'PERFIL_INCOMPLETO');

    const confIncB = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token: tokenB,
      body: { seccionIds: [1], idempotencyKey: 'key-ca23-blocked-b' },
    });
    assert.equal(confIncB.status, 422);
    assert.equal(confIncB.json.code, 'PERFIL_INCOMPLETO');

    // CA-23 paso 3: para 27220452 (con perfil ahora incompleto), la confirmacion previa SIGUE recuperable
    // tanto por consulta de estado como por reintento idempotente con la misma clave
    const statusRecovery = await apiRequest('/api/enrollments/status', { token: tokenA });
    assert.equal(statusRecovery.status, 200);
    assert.equal(statusRecovery.json.status.estado, 'CONFIRMADA');
    assert.equal(statusRecovery.json.status.codigoVerificacion, originalVerification);

    const receiptRecovery = await apiRequest('/api/enrollments/my-receipt', { token: tokenA });
    assert.equal(receiptRecovery.status, 200);
    assert.equal(receiptRecovery.json.receipt.codigoVerificacion, originalVerification);

    const idemRecovery = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token: tokenA,
      body: { seccionIds: [2, 4], idempotencyKey: 'key-ca23-recovery-001' },
    });
    assert.equal(idemRecovery.status, 200);
    assert.equal(idemRecovery.json.idempotentReplay, true);
    assert.equal(idemRecovery.json.receipt.codigoVerificacion, originalVerification);
    await adapter.exec(`UPDATE periodos_academicos SET estado = 'CERRADO' WHERE id = 2;
      INSERT INTO periodos_academicos (codigo, nombre, fecha_inicio, fecha_fin, estado)
       VALUES ('2026-2', 'Periodo siguiente', '2026-08-01', '2026-12-30', 'CONFIGURACION');`);
    const previousPeriodReplay = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token: tokenA,
      body: { seccionIds: [4, 2], idempotencyKey: 'key-ca23-recovery-001' },
    });
    assert.equal(previousPeriodReplay.status, 200);
    assert.deepEqual(previousPeriodReplay.json.receipt, okConfirm.json.receipt);
  } finally {
    cleanup();
  }
});
