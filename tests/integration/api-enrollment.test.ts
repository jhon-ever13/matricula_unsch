import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { D1SqliteAdapter } from '../../apps/api/src/db/d1-sqlite-adapter.ts';
import type { Env } from '../../apps/api/src/db/d1-types.ts';
import { computeHmacSha256Hex } from '../../apps/api/src/modules/auth/crypto.ts';
import {
  buildIzipaySignatureMessage,
  DEFAULT_IZIPAY_SANDBOX_HASH_KEY,
} from '../../apps/api/src/modules/payments/payments.service.ts';
import { createWorkerHandler } from '../../apps/api/src/worker.ts';
import { resetSqliteDatabase } from '../../scripts/db-reset.mjs';

const TEST_DB_PATH = resolve(process.cwd(), 'database/test-integration.sqlite');

function setupTestContext() {
  resetSqliteDatabase(TEST_DB_PATH);
  const adapter = new D1SqliteAdapter(TEST_DB_PATH);
  const worker = createWorkerHandler();
  const env: Env = {
    DB: adapter,
    JWT_SECRET: 'test-jwt-secret-unsch-2025',
    IZIPAY_MODE: 'SIMULATOR',
  };

  async function apiRequest(
    path: string,
    options: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {},
  ) {
    const headers = new Headers(options.headers);
    if (options.body !== undefined) {
      headers.set('Content-Type', 'application/json');
    }
    if (options.token) {
      headers.set('Authorization', `Bearer ${options.token}`);
    }
    const req = new Request(`http://localhost${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const res = await worker.fetch(req, env);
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

  return { adapter, apiRequest, loginAs, cleanup };
}

test('Integracion: cache selectiva HIT/MISS, invalidacion administrativa y proteccion no-store', async () => {
  const { apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const first = await apiRequest('/api/catalog/public-offerings?planId=1');
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('X-Cache-Status'), 'MISS');

    const second = await apiRequest('/api/catalog/public-offerings?planId=1');
    assert.equal(second.status, 200);
    assert.equal(second.headers.get('X-Cache-Status'), 'HIT');

    const studentToken = await loginAs('202100452');
    const privateRes = await apiRequest('/api/offerings', { token: studentToken });
    assert.equal(privateRes.status, 200);
    assert.equal(privateRes.headers.get('Cache-Control'), 'private, no-store');

    const adminToken = await loginAs('admin.oti');
    const patchRes = await apiRequest('/api/admin/sections/3/capacity', {
      method: 'PATCH',
      token: adminToken,
      body: { capacidadMaxima: 25 },
    });
    assert.equal(patchRes.status, 200);

    const afterMutation = await apiRequest('/api/catalog/public-offerings?planId=1');
    assert.equal(afterMutation.status, 200);
    assert.equal(afterMutation.headers.get('X-Cache-Status'), 'MISS');
  } finally {
    cleanup();
  }
});

test('Integracion: autenticacion, RBAC (401/403) y bloqueo por prerrequisito y cruce horario', async () => {
  const { apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const unauth = await apiRequest('/api/offerings');
    assert.equal(unauth.status, 401);

    const studentToken = await loginAs('202100452');
    const forbidden = await apiRequest('/api/admin/overview', { token: studentToken });
    assert.equal(forbidden.status, 403);

    // IS-405 (seccion 8) requiere IS-403 (no aprobado para 202100452)
    const prereqFail = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token: studentToken,
      body: { seccionIds: [8], idempotencyKey: 'key-prereq-test-0001' },
    });
    assert.equal(prereqFail.status, 422);
    assert.equal(prereqFail.json.code, 'PRERREQUISITO_PENDIENTE');

    // Cruce horario (RF-06 / CA-02): IS-402 A (id 4) Lunes 09:00-11:00 vs IS-404 A (id 6) Lunes 09:30-11:30 -> 422 CRUCE_HORARIO
    const conflictFail = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token: studentToken,
      body: { seccionIds: [4, 6], idempotencyKey: 'key-conflict-test-0001' },
    });
    assert.equal(conflictFail.status, 422);
    assert.equal(conflictFail.json.code, 'CRUCE_HORARIO');
  } finally {
    cleanup();
  }
});

test('Integracion: pago PENDIENTE impide confirmar y simulador APROBADO habilita matricula + constancia + idempotencia', async () => {
  const { apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const token = await loginAs('202200890');

    // 1. Con pago PENDIENTE rechaza con 422 PAGO_PENDIENTE (CU-05 paso 2.E)
    const blocked = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token,
      body: { seccionIds: [1, 2], idempotencyKey: 'key-pay-block-0001' },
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

    // 3. Confirmar secciones compatibles (IS-341 A [1], IS-401 A [2], IS-406 U [9])
    const idemKey = 'key-idem-202200890-0001';
    const confirm1 = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token,
      body: { seccionIds: [1, 2, 9], idempotencyKey: idemKey },
    });
    assert.equal(confirm1.status, 201);
    assert.equal(confirm1.json.idempotentReplay, false);
    assert.equal(confirm1.json.receipt.totalCreditos, 10);
    const code1 = confirm1.json.receipt.codigoVerificacion;

    // 4. Reintento con mismo idempotencyKey retorna 200 idempotente sin descontar mas vacantes
    const confirm2 = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token,
      body: { seccionIds: [1, 2, 9], idempotencyKey: idemKey },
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
      .prepare('SELECT vacantes_ocupadas FROM secciones WHERE id = 1')
      .first<{ vacantes_ocupadas: number }>();

    const token = await loginAs('202100452');
    // Seccion 1 (IS-341 A, con vacantes) + Seccion 3 (IS-401 B, 20/20 agotada)
    const res = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token,
      body: { seccionIds: [1, 3], idempotencyKey: 'key-rollback-0001' },
    });
    assert.equal(res.status, 409);
    assert.equal(res.json.code, 'VACANTES_AGOTADAS');

    const after = await adapter
      .prepare('SELECT vacantes_ocupadas FROM secciones WHERE id = 1')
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

test('Integracion: carrera de ultima vacante (25 estudiantes compitiendo por 5 cupos de IS-408 K)', async () => {
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext();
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
            seccionIds: [12], // IS-408 K (capacidad_maxima = 5, vacantes_ocupadas = 0)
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
  const { adapter, apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    // Reducir la seccion 12 (IS-408 K) a exactamente 1 vacante y preparar 30 estudiantes con pago APROBADO
    await adapter
      .prepare('UPDATE secciones SET capacidad_maxima = 1, vacantes_ocupadas = 0 WHERE id = 12')
      .run();

    // Aprobar pago de 202200890 y 202300310 (y asegurarnos de tener 30 cuentas con acceso a plan 1)
    const sampleUser = await adapter
      .prepare("SELECT password_hash FROM usuarios WHERE username = 'est.carga01' LIMIT 1")
      .first<{ password_hash: string }>();
    assert.ok(sampleUser?.password_hash);

    for (let i = 26; i <= 30; i++) {
      const uname = `est.carga${String(i).padStart(2, '0')}`;
      const code = `202499${String(i).padStart(3, '0')}`;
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
          `INSERT INTO estudiantes (usuario_id, codigo_estudiante, dni, programa_id, plan_id, ciclo_actual, serie_actual, promedio_ponderado, condicion_academica)
           VALUES (?, ?, ?, 1, 1, 7, 400, 14.0, 'REGULAR')`,
        )
        .bind(u!.id, code, dni)
        .run();
      const est = await adapter
        .prepare('SELECT id FROM estudiantes WHERE usuario_id = ? LIMIT 1')
        .bind(u!.id)
        .first<{ id: number }>();
      await adapter
        .prepare(
          `INSERT INTO pagos (estudiante_id, periodo_id, codigo_operacion, concepto, monto, estado, pasarela)
           VALUES (?, 2, ?, 'Derecho de Matricula 2025-I', 120.00, 'APROBADO', 'SIMULADOR_BN_IZIPAY')`,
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
    const token = await loginAs('202100452');

    // Confirmar usando cabecera Idempotency-Key (sin pasarla en body)
    const idemHeader = 'hdr-idem-202100452-001';
    const ok1 = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token,
      headers: { 'Idempotency-Key': idemHeader },
      body: { seccionIds: [1, 2] },
    });
    assert.equal(ok1.status, 201);

    // Misma clave y misma huella en distinto orden -> 200 idempotente
    const replay = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token,
      headers: { 'Idempotency-Key': idemHeader },
      body: { seccionIds: [2, 1] },
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.json.idempotentReplay, true);

    // Misma clave con diferente seleccion -> 409 IDEMPOTENCY_CONFLICT
    const conflict = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token,
      headers: { 'Idempotency-Key': idemHeader },
      body: { seccionIds: [1, 9] },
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
  const { apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const tokenOwner = await loginAs('202200890');
    const tokenOther = await loginAs('202100452');

    // 1. Crear orden de pago desde el servidor
    const orderRes = await apiRequest('/api/payments/orders', {
      method: 'POST',
      token: tokenOwner,
    });
    assert.equal(orderRes.status, 201);
    const order = orderRes.json.order;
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

    // 3. Firma invalida -> 401 FIRMA_INVALIDA
    const badSig = await apiRequest('/api/payments/izipay/result', {
      method: 'POST',
      body: {
        orderNumber: order.orderNumber,
        transactionId: 'TXN-BAD-001',
        merchantCode: checkout.merchantCode,
        amount: order.monto,
        currency: 'PEN',
        status: 'AUTHORIZED',
        signature: '0'.repeat(64),
      },
    });
    assert.equal(badSig.status, 401);
    assert.equal(badSig.json.code, 'FIRMA_INVALIDA');

    // Helper para firmar con la clave del entorno de prueba
    async function signResult(status: string, amount = order.monto, txId = 'TXN-001') {
      const msg = buildIzipaySignatureMessage({
        orderNumber: order.orderNumber,
        transactionId: txId,
        merchantCode: checkout.merchantCode,
        amount,
        currency: 'PEN',
        status,
      });
      const signature = await computeHmacSha256Hex(msg, DEFAULT_IZIPAY_SANDBOX_HASH_KEY);
      return {
        orderNumber: order.orderNumber,
        transactionId: txId,
        merchantCode: checkout.merchantCode,
        amount,
        currency: 'PEN',
        status,
        signature,
      };
    }

    // 4. Discrepancia de monto -> 400 DISCREPANCIA_ORDEN
    const badAmount = await apiRequest('/api/payments/izipay/result', {
      method: 'POST',
      body: await signResult('AUTHORIZED', 1.0, 'TXN-TAMPER-001'),
    });
    assert.equal(badAmount.status, 400);
    assert.equal(badAmount.json.code, 'DISCREPANCIA_ORDEN');

    // 5. Resultado incierto permanece PENDIENTE
    const uncertain = await apiRequest('/api/payments/izipay/result', {
      method: 'POST',
      body: await signResult('UNCERTAIN', order.monto, 'TXN-UNC-001'),
    });
    assert.equal(uncertain.status, 200);
    assert.equal(uncertain.json.order.estado, 'PENDIENTE');

    // 6. Resultado rechazado actualiza a RECHAZADO
    const declined = await apiRequest('/api/payments/izipay/result', {
      method: 'POST',
      body: await signResult('DECLINED', order.monto, 'TXN-DEC-001'),
    });
    assert.equal(declined.status, 200);
    assert.equal(declined.json.order.estado, 'RECHAZADO');
    assert.equal(declined.json.payment.estado, 'RECHAZADO');

    // 7. Resultado aprobado actualiza orden y pagos a APROBADO
    const approved = await apiRequest('/api/payments/izipay/result', {
      method: 'POST',
      body: await signResult('AUTHORIZED', order.monto, 'TXN-OK-001'),
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.json.duplicate, false);
    assert.equal(approved.json.order.estado, 'APROBADO');
    assert.equal(approved.json.payment.estado, 'APROBADO');

    // 8. Notificacion duplicada conserva estado APROBADO valido
    const dup = await apiRequest('/api/payments/izipay/result', {
      method: 'POST',
      body: await signResult('DECLINED', order.monto, 'TXN-DUP-002'),
    });
    assert.equal(dup.status, 200);
    assert.equal(dup.json.duplicate, true);
    assert.equal(dup.json.order.estado, 'APROBADO');
    assert.equal(dup.json.payment.estado, 'APROBADO');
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

    const studentToken = await loginAs('202100452');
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
      body: { identifier: '202100452', password: 'Unsch2025!' },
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
  const { apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const token = await loginAs('202100452');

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
      body: { seccionIds: [1, 2], expectedVersion: 0 },
    });
    assert.equal(save1.status, 200);
    assert.equal(save1.json.draft.version, 1);

    const staleSave = await apiRequest('/api/enrollments/draft', {
      method: 'PUT',
      token,
      body: { seccionIds: [1], expectedVersion: 0 },
    });
    assert.equal(staleSave.status, 409);
    assert.equal(staleSave.json.code, 'VERSION_OBSOLETA');

    const getDraft = await apiRequest('/api/enrollments/draft', { token });
    assert.equal(getDraft.status, 200);
    assert.deepEqual(getDraft.json.draft.seccionIds, [1, 2]);
    assert.equal(getDraft.json.draft.version, 1);

    // CU-13: Buscar alternativas compatibles para IS-401 (cursoId 5) cuando Sec B (id 3) esta agotada
    // Sec A (id 2) tiene vacantes y no se cruza con IS-341 A (id 1)
    const altRes = await apiRequest('/api/offerings/alternatives?cursoId=5&selectedSeccionIds=1,3', {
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
      creditos: number;
      serie: number;
      tipo: string;
      areaCurricular: string;
      esNoExonerable: boolean;
      creditosRequisito: number;
    }>;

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
      body: { identifier: '202100452', password: 'Unsch2025!' },
    });
    assert.equal(httpsLogin.status, 200);
    assert.equal(httpsLogin.headers.get('X-Request-Id'), 'req-trace-cf-001');
    assert.ok((httpsLogin.headers.get('Server-Timing') ?? '').startsWith('app;dur='));
    assert.equal(httpsLogin.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.ok((httpsLogin.headers.get('Set-Cookie') ?? '').includes('Secure'));

    const pubRes = await apiRequest('/api/public/structure');
    assert.equal(pubRes.headers.get('Cache-Control'), 'public, max-age=30, s-maxage=30');

    const studentToken = httpsLogin.json.token as string;
    const adminToken = await loginAs('admin.oti');

    // 2. RF-05: /api/academic/eligible-courses excluye inelegibles (IS-405 id 8 sin IS-403) y expone motivoBloqueo
    const eligRes = await apiRequest('/api/academic/eligible-courses', { token: studentToken });
    assert.equal(eligRes.status, 200);
    const eligibleIds = (eligRes.json.data.sections as Array<{ id: number }>).map((s) => s.id);
    const ineligibleList = eligRes.json.data.ineligibleSections as Array<{
      id: number;
      motivoBloqueo: string;
    }>;
    assert.ok(!eligibleIds.includes(8), 'IS-405 no debe figurar en sections elegibles');
    const blockedIs405 = ineligibleList.find((s) => s.id === 8);
    assert.ok(blockedIs405?.motivoBloqueo.includes('IS-403'));

    // 3. RF-20 / CA-03: Publicar politica versionada con tope 6 cr. para REGULAR -> 8 cr. da 422 EXCESO_CREDITOS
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
      body: { seccionIds: [1, 2], idempotencyKey: 'key-pol-excess-001' }, // 4 + 4 = 8 cr > 6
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
      body: { seccionIds: [1, 2], idempotencyKey: 'key-ca09-confirm-001' },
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
    assert.equal(meClosed.json.profile.codigoEstudiante, '202100452');
    assert.equal(meClosed.json.turn.estadoTurno, 'CERRADO');

    const offClosed = await apiRequest('/api/offerings', { token: studentToken });
    assert.equal(offClosed.status, 200);
    assert.equal(offClosed.json.data.turnBlocked, true);
    assert.equal(offClosed.json.data.sections.length, 0);

    // Reintento idempotente con misma clave tras el cierre sigue devolviendo 200 (RF-10, CA-09)
    const replayAfterClose = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token: studentToken,
      body: { seccionIds: [1, 2], idempotencyKey: 'key-ca09-confirm-001' },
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
