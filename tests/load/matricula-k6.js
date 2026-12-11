import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:8788';

export const matriculasConfirmadas = new Counter('matriculas_confirmadas');
export const rechazosSinVacante = new Counter('rechazos_sin_vacante');

export const options = {
  scenarios: {
    catalog_reads: {
      executor: 'ramping-vus',
      startVUs: 2,
      stages: [
        { duration: '5s', target: 10 },
        { duration: '10s', target: 10 },
        { duration: '3s', target: 0 },
      ],
      exec: 'readCatalogScenario',
    },
    last_vacancy_race: {
      executor: 'per-vu-iterations',
      vus: 25,
      iterations: 1,
      startTime: '3s',
      maxDuration: '15s',
      exec: 'lastVacancyRaceScenario',
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<2000'],
    'checks{scenario:catalog_reads}': ['rate>0.99'],
  },
};

export function readCatalogScenario() {
  const resPortal = http.get(`${BASE_URL}/api/public/portal`);
  check(resPortal, {
    'portal 200 OK': (r) => r.status === 200,
  });

  const resCat = http.get(`${BASE_URL}/api/catalog/public-offerings?planId=1`);
  check(resCat, {
    'catalogo 200 OK': (r) => r.status === 200,
    'header cache presente': (r) => Boolean(r.headers['X-Cache-Status']),
  });
  sleep(0.2);
}

export function lastVacancyRaceScenario() {
  const vuIdx = __VU; // 1 .. 25
  const username = `est.carga${String(vuIdx).padStart(2, '0')}`;

  const loginRes = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ identifier: username, password: 'Unsch2025!' }),
    { headers: { 'Content-Type': 'application/json' } },
  );

  check(loginRes, {
    'login estudiante carga 200': (r) => r.status === 200,
  });

  const token = loginRes.json('token');
  const confirmRes = http.post(
    `${BASE_URL}/api/enrollments/confirm`,
    JSON.stringify({
      seccionIds: [12], // IS-480 K (capacidad_maxima = 5)
      idempotencyKey: `k6-race-${username}-2025-1`,
    }),
    {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    },
  );

  if (confirmRes.status === 201) {
    matriculasConfirmadas.add(1);
  } else if (confirmRes.status === 409) {
    rechazosSinVacante.add(1);
  }

  check(confirmRes, {
    'respuesta controlada 201 o 409': (r) => r.status === 201 || r.status === 409,
  });
}
