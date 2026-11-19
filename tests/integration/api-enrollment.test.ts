import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { D1SqliteAdapter } from '../../apps/api/src/db/d1-sqlite-adapter.ts';
import type { Env } from '../../apps/api/src/db/d1-types.ts';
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
    options: { method?: string; token?: string; body?: unknown } = {},
  ) {
    const headers = new Headers();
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
    assert.equal(prereqFail.status, 400);
    assert.equal(prereqFail.json.code, 'PRERREQUISITO_PENDIENTE');

    // Cruce horario: IS-402 A (id 4) Lunes 09:00-11:00 vs IS-404 A (id 6) Lunes 09:30-11:30
    const conflictFail = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token: studentToken,
      body: { seccionIds: [4, 6], idempotencyKey: 'key-conflict-test-0001' },
    });
    assert.equal(conflictFail.status, 409);
    assert.equal(conflictFail.json.code, 'CRUCE_HORARIO');
  } finally {
    cleanup();
  }
});

test('Integracion: pago PENDIENTE impide confirmar y simulador APROBADO habilita matricula + constancia + idempotencia', async () => {
  const { apiRequest, loginAs, cleanup } = setupTestContext();
  try {
    const token = await loginAs('202200890');

    // 1. Con pago PENDIENTE rechaza
    const blocked = await apiRequest('/api/enrollments/confirm', {
      method: 'POST',
      token,
      body: { seccionIds: [1, 2], idempotencyKey: 'key-pay-block-0001' },
    });
    assert.equal(blocked.status, 400);
    assert.equal(blocked.json.code, 'PAGO_NO_APROBADO');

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
    assert.equal(res.json.code, 'SECCION_SIN_VACANTES');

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
      (r) => r.status === 409 && r.json.code === 'SECCION_SIN_VACANTES',
    ).length;

    assert.equal(createdCount, 5, 'Deben confirmarse exactamente 5 vacantes');
    assert.equal(conflictCount, 20, 'Los otros 20 deben recibir 409 SECCION_SIN_VACANTES');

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
